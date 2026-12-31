import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  copyFile,
  link,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  statfs,
  utimes,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import { extractErrorMessage } from "@checkstack/common";
import type { StorageNamespaceDefinition } from "@checkstack/storage-backend-api";
import type { SpeechPlatform } from "@checkstack/voice-backend-api";
import type { SpeechInstallPins, SpeechPackReport } from "../schema";
import { extractArchive, installDirectory } from "./archive";
import { z } from "zod";

/**
 * The per-pod reconciler of the speech library.
 *
 * Desired state is a Postgres table (`speech_installs`); this module makes ONE
 * pod's data volume (`<dataDir>/voice/engines/<entry>`) match it. Every app pod
 * runs it at boot and when the install-changed event arrives; satellites never
 * do. Where the bytes come from, in order:
 *
 * 1. the storage platform (namespace `voice-speech`, large objects), when a
 *    large-file adapter is configured and the artifact is already there;
 * 2. upstream, through `fetchVerified` (mirrors, proxy, trusted CAs, SHA-256
 *    and size checked). With a large adapter ONE pod does this under a database
 *    lease and stores the file for the others; without one, every pod downloads
 *    for itself.
 *
 * Nothing downloaded is executed during extraction. Archives are written to a
 * temp directory and renamed into place atomically; a checksum mismatch deletes
 * the partial file and reports `failed` with the reason.
 *
 * Several pods may share one data volume. Every pod downloads and unpacks
 * under names of its own, publishes by atomic rename, and clears another
 * pod's leftovers only once nothing has touched them for {@link ABANDONED_MS}.
 */

export const VOICE_SPEECH_NAMESPACE = "voice-speech";

/**
 * The `voice-speech` storage namespace, defined ONCE. The voice plugin owns it:
 * the app registers it (its library store lists what is still referenced), and
 * the init-container prefetch registers the same definition from its own
 * process, acting for the voice plugin, so the two never define it differently.
 */
export function speechNamespaceDefinition({
  listReferenced,
}: {
  listReferenced?: StorageNamespaceDefinition["listReferenced"];
} = {}): StorageNamespaceDefinition {
  return {
    id: VOICE_SPEECH_NAMESPACE,
    sizeClass: "large",
    label: "Voice: speech models",
    description:
      "Speech engine and model files downloaded once and shared with every server.",
    ...(listReferenced ? { listReferenced } : {}),
  };
}
export const LEASE_MS = 20 * 60_000;
export const WAIT_FOR_PEER_MS = 25 * 60_000;
/** A temporary file or folder untouched this long belongs to nobody. */
export const ABANDONED_MS = 60 * 60_000;
/** How often a pod marks its staging folder as in use. */
const HEARTBEAT_MS = 60_000;
const STAMP_FILE = ".installed.json";

export type PodEntryState = (
  | { state: "installing"; progress: number | undefined }
  | { state: "ready" }
  | { state: "failed"; reason: string }
) & {
  /** Entries with packs: each pack's own state. */
  packs?: Record<string, SpeechPackReport>;
};

export interface PackGroup {
  id: string;
  artifactIds: string[];
}

export interface DesiredEntry {
  entryId: string;
  pins: SpeechInstallPins;
  /**
   * The installed packs of an entry with packs. Such an entry is installed file
   * by file into its folder, so adding or removing a pack leaves the others
   * where they are and usable.
   */
  packs?: PackGroup[];
}

/** The packs of `pins`: every pack of the entry whose files are all pinned. */
export function packGroupsOf({
  packs,
  pins,
}: {
  packs: readonly PackGroup[] | undefined;
  pins: SpeechInstallPins;
}): PackGroup[] | undefined {
  if (!packs) return undefined;
  const pinned = new Set(pins.artifacts.map((artifact) => artifact.id));
  return packs
    .filter((pack) => pack.artifactIds.every((id) => pinned.has(id)))
    .map(({ id, artifactIds }) => ({ id, artifactIds: [...artifactIds] }));
}

/** Large-object storage as the reconciler uses it (a subset of the storage service). */
export interface ReconcilerStorage {
  /** `ready` when a large-file adapter can hold the objects. */
  isReady(): Promise<boolean>;
  has(args: { sha256: string }): Promise<boolean>;
  get(args: {
    sha256: string;
  }): Promise<ReadableStream<Uint8Array> | undefined>;
  put(args: {
    sha256: string;
    size: number;
    body: ReadableStream<Uint8Array>;
  }): Promise<void>;
}

export interface ReconcilerNetwork {
  fetchVerified(args: {
    url: string;
    sha256: string;
    size: number;
    onProgress?: (progress: {
      receivedBytes: number;
      totalBytes: number | undefined;
    }) => void;
    signal?: AbortSignal;
  }): Promise<ReadableStream<Uint8Array>>;
}

/** A compare-and-set lease in the shared database. */
export interface ReconcilerLeases {
  /** True when this pod now holds (or already held) the lease. */
  acquire(args: {
    sha256: string;
    holder: string;
    ttlMs: number;
  }): Promise<boolean>;
  release(args: { sha256: string; holder: string }): Promise<void>;
}

export interface ReconcilerDeps {
  /** `<dataDir>/voice` */
  voiceDir: string;
  podId: string;
  platform: SpeechPlatform;
  network: ReconcilerNetwork;
  storage?: ReconcilerStorage;
  leases: ReconcilerLeases;
  report: (args: { entryId: string; status: PodEntryState }) => Promise<void>;
  forgetEntry: (args: { entryId: string }) => Promise<void>;
  log?: (message: string) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Poll interval while waiting for another pod's download. */
  peerPollMs?: number;
  waitForPeerMs?: number;
}

export const enginesDirOf = ({ voiceDir }: { voiceDir: string }) =>
  path.join(voiceDir, "engines");
export const entryDirOf = ({
  voiceDir,
  entryId,
}: {
  voiceDir: string;
  entryId: string;
}) => path.join(enginesDirOf({ voiceDir }), entryId);
const downloadsDirOf = ({ voiceDir }: { voiceDir: string }) =>
  path.join(voiceDir, "downloads");

/** A short fingerprint of what an entry is pinned to on this platform. */
export function stampOf({
  pins,
  platform,
}: {
  pins: SpeechInstallPins;
  platform: SpeechPlatform;
}): string {
  const parts = pins.artifacts.map((artifact) => {
    const source = artifact.sources[platform];
    return `${artifact.id}:${source?.sha256 ?? "unsupported"}`;
  });
  return createHash("sha256").update(parts.join("|")).digest("hex");
}

/** One file of a pack install, as the stamp records it. */
const StampedFileSchema = z.object({ sha256: z.string(), name: z.string() });
type StampedFiles = Record<string, z.infer<typeof StampedFileSchema>>;
const StampSchema = z.object({
  stamp: z.string().optional(),
  files: z.record(z.string(), StampedFileSchema).optional(),
});

async function readStampFile({
  dir,
}: {
  dir: string;
}): Promise<z.infer<typeof StampSchema> | undefined> {
  try {
    return StampSchema.parse(
      JSON.parse(await readFile(path.join(dir, STAMP_FILE), "utf8")),
    );
  } catch {
    return undefined;
  }
}

const readStamp = async ({ dir }: { dir: string }) => {
  const file = await readStampFile({ dir });
  return file?.stamp;
};

/**
 * The files of a pack install that are on this server now, by artifact id:
 * those the stamp records and the folder still holds.
 */
export async function installedFilesOf({
  voiceDir,
  entryId,
}: {
  voiceDir: string;
  entryId: string;
}): Promise<Record<string, string>> {
  const dir = entryDirOf({ voiceDir, entryId });
  const stamped = await readStampFile({ dir });
  const recorded = stamped?.files ?? {};
  const present: Record<string, string> = {};
  for (const [id, file] of Object.entries(recorded)) {
    const target = path.join(dir, path.basename(file.name));
    if (await stat(target).then((info) => info.isFile(), () => false))
      present[id] = target;
  }
  return present;
}

/** Unpack one gzip file, refusing to write more than `limit` bytes. */
export async function gunzipLimited({
  source,
  target,
  limit,
}: {
  source: string;
  target: string;
  limit: number;
}): Promise<void> {
  let written = 0;
  const bounded = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      written += chunk.byteLength;
      if (written > limit) {
        done(new Error("The file unpacks to more than it may; refusing it."));
      } else done(null, chunk);
    },
  });
  try {
    await pipeline(
      createReadStream(source),
      createGunzip(),
      bounded,
      createWriteStream(target),
    );
  } catch (error) {
    await rm(target, { force: true });
    throw isNoSpace(error)
      ? new Error(noSpaceMessage(limit), { cause: error })
      : error;
  }
}

/** Whether the entry is fully installed on this pod's volume for these pins. */
export async function isInstalledLocally({
  voiceDir,
  entryId,
  pins,
  platform,
}: {
  voiceDir: string;
  entryId: string;
  pins: SpeechInstallPins;
  platform: SpeechPlatform;
}): Promise<boolean> {
  return (
    (await readStamp({ dir: entryDirOf({ voiceDir, entryId }) })) ===
    stampOf({ pins, platform })
  );
}

class ChecksumError extends Error {}

const MB = 1_000_000;

/** The reason people read when the data volume cannot hold a file. */
const noSpaceMessage = (needed: number): string =>
  `Not enough disk space on the data volume: this needs ${Math.ceil(needed / MB)} MB. Free some space; it is tried again every minute.`;

const isNoSpace = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error.code === "ENOSPC" || error.code === "EDQUOT");

/** Refuse before downloading hundreds of megabytes that cannot fit. */
async function assertFreeSpace({
  dir,
  needed,
}: {
  dir: string;
  needed: number;
}): Promise<void> {
  // A file system that cannot say how full it is must not block the install.
  const free = await statfs(dir).then(
    (info) => info.bavail * info.bsize,
    () => Number.POSITIVE_INFINITY,
  );
  if (free < needed) throw new Error(noSpaceMessage(needed));
}

/**
 * Stream into `target`, hashing; refuse more than `size` bytes; verify at the
 * end. Every write is awaited on the file handle, so a failing disk rejects
 * here and is reported on the entry, instead of being an event nobody handles.
 */
async function writeVerified({
  stream,
  target,
  sha256,
  size,
  onBytes,
}: {
  stream: ReadableStream<Uint8Array>;
  target: string;
  sha256: string;
  size: number;
  onBytes?: (received: number) => void;
}): Promise<void> {
  const hash = createHash("sha256");
  const out = await open(target, "w");
  let received = 0;
  try {
    for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
      received += chunk.byteLength;
      if (received > size)
        throw new ChecksumError(
          "The download is larger than expected; refusing it.",
        );
      hash.update(chunk);
      await out.writeFile(chunk);
      onBytes?.(received);
    }
  } catch (error) {
    throw isNoSpace(error)
      ? new Error(noSpaceMessage(size), { cause: error })
      : error;
  } finally {
    await out.close();
  }
  const digest = hash.digest("hex");
  if (received !== size)
    throw new ChecksumError(
      `Unexpected size: got ${received} bytes, expected ${size}.`,
    );
  if (digest !== sha256) {
    throw new ChecksumError(
      `The downloaded file is not the expected one (checksum ${digest.slice(0, 12)}..., expected ${sha256.slice(0, 12)}...).`,
    );
  }
}

/** The result of making one artifact's bytes available on disk. */
async function fetchArtifactFile({
  deps,
  source,
  file,
  onProgress,
}: {
  deps: ReconcilerDeps;
  source: { url: string; sha256: string; size: number };
  file: string;
  onProgress: (received: number) => void;
}): Promise<{ from: "storage" | "upstream" }> {
  const partial = `${file}.${deps.podId}.partial`;
  const sleep =
    deps.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = deps.now ?? Date.now;
  const storageReady = deps.storage
    ? await deps.storage.isReady().catch(() => false)
    : false;
  const pull = async (): Promise<boolean> => {
    if (!deps.storage) return false;
    const body = await deps.storage.get({ sha256: source.sha256 });
    if (!body) return false;
    try {
      await writeVerified({
        stream: body,
        target: partial,
        ...source,
        onBytes: onProgress,
      });
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
    await rename(partial, file);
    return true;
  };

  if (storageReady && deps.storage) {
    if (await pull()) return { from: "storage" };
    const deadline = now() + (deps.waitForPeerMs ?? WAIT_FOR_PEER_MS);
    while (now() < deadline) {
      const acquired = await deps.leases.acquire({
        sha256: source.sha256,
        holder: deps.podId,
        ttlMs: LEASE_MS,
      });
      if (acquired) {
        try {
          // Another pod may have finished between our check and the lease.
          if (await pull()) return { from: "storage" };
          await downloadUpstream({ deps, source, partial, onProgress });
          await rename(partial, file);
          await deps.storage.put({
            sha256: source.sha256,
            size: source.size,
            body: Bun.file(file).stream() as ReadableStream<Uint8Array>,
          });
          return { from: "upstream" };
        } finally {
          await deps.leases.release({
            sha256: source.sha256,
            holder: deps.podId,
          });
        }
      }
      // Another pod is downloading: wait for it to land in storage.
      await sleep(deps.peerPollMs ?? 2000);
      if (await pull()) return { from: "storage" };
    }
    throw new Error(
      "Timed out waiting for another server to download this file. It will be retried.",
    );
  }

  await downloadUpstream({ deps, source, partial, onProgress });
  await rename(partial, file);
  return { from: "upstream" };
}

async function downloadUpstream({
  deps,
  source,
  partial,
  onProgress,
}: {
  deps: ReconcilerDeps;
  source: { url: string; sha256: string; size: number };
  partial: string;
  onProgress: (received: number) => void;
}): Promise<void> {
  try {
    const stream = await deps.network.fetchVerified({
      url: source.url,
      sha256: source.sha256,
      size: source.size,
      onProgress: ({ receivedBytes }) => onProgress(receivedBytes),
    });
    await writeVerified({
      stream,
      target: partial,
      ...source,
      onBytes: onProgress,
    });
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

/** The name a single-file artifact is stored under. */
const storedNameOf = (artifact: SpeechInstallPins["artifacts"][number]) =>
  artifact.fileName ?? artifact.id;

/** Download (or take) one artifact and unpack it into `staged`. */
async function placeArtifact({
  deps,
  artifact,
  staged,
  onProgress,
}: {
  deps: ReconcilerDeps;
  artifact: SpeechInstallPins["artifacts"][number];
  staged: string;
  onProgress: (received: number) => void;
}): Promise<void> {
  const source = artifact.sources[deps.platform]!;
  const downloads = downloadsDirOf({ voiceDir: deps.voiceDir });
  const file = path.join(downloads, `${source.sha256}.bin`);
  // A hard link of this pod's own, so another pod removing the download
  // cannot take it away halfway.
  const own = path.join(staged, `.download-${source.sha256}`);
  for (let attempt = 0; !(await claimDownload({ file, own, source })); ) {
    if (++attempt > 3)
      throw new Error(
        "The downloaded file kept disappearing. It will be retried.",
      );
    await assertFreeSpace({
      dir: staged,
      needed: source.size + (artifact.unpackedBytes ?? 0),
    });
    await fetchArtifactFile({ deps, source, file, onProgress });
  }
  await rm(file, { force: true });
  if (artifact.kind === "file") {
    await rename(own, path.join(staged, storedNameOf(artifact)));
  } else if (artifact.kind === "gz") {
    await gunzipLimited({
      source: own,
      target: path.join(staged, storedNameOf(artifact)),
      limit: artifact.unpackedBytes ?? 0,
    });
    await rm(own, { force: true });
  } else {
    if (artifact.kind !== "apk" && artifact.kind !== "tar.gz") {
      throw new Error(
        `"${artifact.id}" has the artifact kind "${artifact.kind}", which this version of Checkstack cannot unpack.`,
      );
    }
    const archive = new Uint8Array(await readFile(own));
    await rm(own, { force: true });
    await extractArchive({
      archive,
      kind: artifact.kind,
      destination: staged,
    });
  }
}

/** Write the stamp of a pack install, atomically. */
async function writePackStamp({
  dir,
  files,
  stamp,
  podId,
}: {
  dir: string;
  files: StampedFiles;
  stamp: string;
  podId: string;
}): Promise<void> {
  const temporary = path.join(dir, `${STAMP_FILE}.${podId}.tmp`);
  await writeFile(
    temporary,
    JSON.stringify({ stamp, files, at: new Date().toISOString() }),
  );
  await rename(temporary, path.join(dir, STAMP_FILE));
}

/**
 * Bring the folder of an entry with packs to its pins, one file at a time: the
 * files already there stay (and stay usable), the files of removed packs go, and
 * a pack that fails leaves the others installed.
 */
async function installPacks({
  deps,
  entry,
  packs,
  report,
}: {
  deps: ReconcilerDeps;
  entry: DesiredEntry;
  packs: PackGroup[];
  report: (status: PodEntryState) => Promise<void>;
}): Promise<PodEntryState> {
  const { voiceDir, platform, podId } = deps;
  const dir = entryDirOf({ voiceDir, entryId: entry.entryId });
  await mkdir(dir, { recursive: true });
  await mkdir(downloadsDirOf({ voiceDir }), { recursive: true });
  const byId = new Map(entry.pins.artifacts.map((item) => [item.id, item]));
  const present = await installedFilesOf({ voiceDir, entryId: entry.entryId });
  const earlier = await readStampFile({ dir });
  const recorded = earlier?.files ?? {};
  const files: StampedFiles = {};
  for (const [id, record] of Object.entries(recorded)) {
    if (present[id] === undefined) continue;
    if (byId.has(id)) files[id] = record;
    else await rm(present[id], { force: true });
  }
  await writePackStamp({ dir, files, stamp: "", podId });

  const current = (id: string) =>
    files[id]?.sha256 === byId.get(id)?.sources[platform]?.sha256 &&
    files[id] !== undefined;
  const inPacks = new Set(packs.flatMap((pack) => pack.artifactIds));
  const shared = [...byId.keys()].filter((id) => !inPacks.has(id));
  const reports: Record<string, SpeechPackReport> = {};
  for (const pack of packs) {
    reports[pack.id] = [...shared, ...pack.artifactIds].every((id) =>
      current(id),
    )
      ? { state: "ready" }
      : { state: "installing", progress: 0 };
  }
  const total = [...byId.values()]
    .filter((artifact) => !current(artifact.id))
    .reduce((sum, artifact) => sum + (artifact.sources[platform]?.size ?? 0), 0);
  let done = 0;
  const overall = (extra: number): PodEntryState => ({
    state: "installing",
    progress: total === 0 ? 0 : Math.min(1, (done + extra) / total),
    packs: structuredClone(reports),
  });
  await report(overall(0));

  const staged = path.join(
    enginesDirOf({ voiceDir }),
    `.staging-${entry.entryId}-${podId}-${crypto.randomUUID().slice(0, 8)}`,
  );
  await mkdir(staged, { recursive: true });
  const heartbeat = setInterval(() => {
    const at = new Date();
    void utimes(staged, at, at).catch(() => {});
  }, HEARTBEAT_MS);
  let lastReport = 0;
  const now = deps.now ?? Date.now;
  const fetchOne = async (id: string, packId?: string) => {
    if (current(id)) return;
    const artifact = byId.get(id)!;
    const source = artifact.sources[platform];
    if (!source) throw new Error(`"${id}" is not available for ${platform}.`);
    await placeArtifact({
      deps,
      artifact,
      staged,
      onProgress: (received) => {
        if (now() - lastReport < 1000) return;
        lastReport = now();
        if (packId !== undefined)
          reports[packId] = {
            state: "installing",
            progress: Math.min(1, received / source.size),
          };
        void report(overall(received)).catch(() => {});
      },
    });
    const name = storedNameOf(artifact);
    await rename(path.join(staged, name), path.join(dir, name));
    files[id] = { sha256: source.sha256, name };
    done += source.size;
    await writePackStamp({ dir, files, stamp: "", podId });
  };
  const reasons: string[] = [];
  try {
    let sharedProblem: string | undefined;
    try {
      for (const id of shared) await fetchOne(id);
    } catch (error) {
      sharedProblem = extractErrorMessage(error).slice(0, 500);
      reasons.push(sharedProblem);
    }
    for (const pack of packs) {
      try {
        if (sharedProblem !== undefined) throw new Error(sharedProblem);
        for (const id of pack.artifactIds) await fetchOne(id, pack.id);
        reports[pack.id] = { state: "ready" };
      } catch (error) {
        const reason = extractErrorMessage(error).slice(0, 500);
        reports[pack.id] = { state: "failed", reason };
        if (sharedProblem === undefined) reasons.push(reason);
      }
      await report(overall(0));
    }
  } finally {
    clearInterval(heartbeat);
    await rm(staged, { recursive: true, force: true });
  }
  if (reasons.length > 0)
    return { state: "failed", reason: reasons[0]!, packs: reports };
  await writePackStamp({
    dir,
    files,
    stamp: stampOf({ pins: entry.pins, platform }),
    podId,
  });
  return { state: "ready", packs: reports };
}

/** Install one entry on this pod. Throws with a human reason on failure. */
async function installEntry({
  deps,
  entry,
  setProgress,
}: {
  deps: ReconcilerDeps;
  entry: DesiredEntry;
  setProgress: (fraction: number) => void;
}): Promise<void> {
  const { voiceDir, platform } = deps;
  const unsupported = entry.pins.artifacts.find(
    (artifact) => artifact.sources[platform] === undefined,
  );
  if (unsupported)
    throw new Error(`"${unsupported.id}" is not available for ${platform}.`);
  const total = entry.pins.artifacts.reduce(
    (sum, artifact) => sum + (artifact.sources[platform]?.size ?? 0),
    0,
  );
  let done = 0;
  const staged = path.join(
    enginesDirOf({ voiceDir }),
    `.staging-${entry.entryId}-${deps.podId}-${crypto.randomUUID().slice(0, 8)}`,
  );
  await mkdir(downloadsDirOf({ voiceDir }), { recursive: true });
  await mkdir(staged, { recursive: true });
  // Writing into a file does not touch the folder: say that it is in use.
  const heartbeat = setInterval(() => {
    const at = new Date();
    void utimes(staged, at, at).catch(() => {});
  }, HEARTBEAT_MS);
  try {
    for (const artifact of entry.pins.artifacts) {
      await placeArtifact({
        deps,
        artifact,
        staged,
        onProgress: (received) =>
          setProgress(Math.min(1, (done + received) / total)),
      });
      done += artifact.sources[platform]!.size;
      setProgress(Math.min(1, done / total));
    }
    await writeFile(
      path.join(staged, STAMP_FILE),
      JSON.stringify({
        stamp: stampOf({ pins: entry.pins, platform }),
        at: new Date().toISOString(),
      }),
    );
    try {
      await installDirectory({
        staged,
        final: entryDirOf({ voiceDir, entryId: entry.entryId }),
      });
    } catch (error) {
      // Another pod on this volume may have published the same entry first.
      const published = await isInstalledLocally({
        voiceDir,
        entryId: entry.entryId,
        pins: entry.pins,
        platform,
      });
      if (!published) throw error;
      await rm(staged, { recursive: true, force: true });
    }
  } catch (error) {
    await rm(staged, { recursive: true, force: true });
    throw error;
  } finally {
    clearInterval(heartbeat);
  }
}

/** Link the finished download `file` to `own`. False when there is none. */
async function claimDownload({
  file,
  own,
  source,
}: {
  file: string;
  own: string;
  source: { size: number };
}): Promise<boolean> {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size !== source.size) return false;
    await link(file, own).catch(async (error: unknown) => {
      if (isNotFound(error)) throw error;
      // A volume without hard links.
      await copyFile(file, own);
    });
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

const isNotFound = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "ENOENT";

/** Remove temporary files and folders no pod has touched for a long time. */
async function removeAbandoned({
  dir,
  names,
  now,
}: {
  dir: string;
  names: string[];
  now: number;
}): Promise<void> {
  for (const name of names) {
    const target = path.join(dir, name);
    const touched = await stat(target).then(
      (info) => info.mtimeMs,
      // Gone meanwhile: nothing to remove.
      () => now,
    );
    if (now - touched < ABANDONED_MS) continue;
    await rm(target, { recursive: true, force: true });
  }
}

/** Names starting with a dot, and replaced installs, are temporary. */
function isTemporary(name: string): boolean {
  return name.startsWith(".") || name.includes(".old-");
}

export interface ReconcileResult {
  ready: string[];
  failed: Array<{ entryId: string; reason: string }>;
  removed: string[];
}

/**
 * One reconcile pass over the desired state. Never throws: every failure is
 * reported per entry. Idempotent and cheap when nothing changed (one stamp
 * file read per entry).
 */
export async function reconcileSpeechEngines({
  deps,
  desired,
  removeUnlisted = true,
}: {
  deps: ReconcilerDeps;
  desired: readonly DesiredEntry[];
  /** Delete engines on the volume that are not in `desired` (the app). The prefetch command keeps them. */
  removeUnlisted?: boolean;
}): Promise<ReconcileResult> {
  const log = deps.log ?? (() => {});
  const result: ReconcileResult = { ready: [], failed: [], removed: [] };
  const wanted = new Set(desired.map((entry) => entry.entryId));

  // Uninstalled entries: delete the local copy and the pod's report.
  const present = await readdir(
    enginesDirOf({ voiceDir: deps.voiceDir }),
  ).catch((): string[] => []);
  for (const name of removeUnlisted ? present : []) {
    if (wanted.has(name) || isTemporary(name)) continue;
    await rm(path.join(enginesDirOf({ voiceDir: deps.voiceDir }), name), {
      recursive: true,
      force: true,
    });
    await deps.forgetEntry({ entryId: name });
    result.removed.push(name);
    log(`Removed speech engine ${name} (no longer installed).`);
  }

  const time = (deps.now ?? Date.now)();
  await removeAbandoned({
    dir: enginesDirOf({ voiceDir: deps.voiceDir }),
    names: present.filter((name) => isTemporary(name)),
    now: time,
  });
  const downloads = await readdir(
    downloadsDirOf({ voiceDir: deps.voiceDir }),
  ).catch((): string[] => []);
  await removeAbandoned({
    dir: downloadsDirOf({ voiceDir: deps.voiceDir }),
    names: downloads,
    now: time,
  });

  for (const entry of desired) {
    if (
      await isInstalledLocally({
        voiceDir: deps.voiceDir,
        entryId: entry.entryId,
        pins: entry.pins,
        platform: deps.platform,
      })
    ) {
      await deps.report({
        entryId: entry.entryId,
        status: {
          state: "ready",
          ...(entry.packs
            ? {
                packs: Object.fromEntries(
                  entry.packs.map((pack) => [pack.id, { state: "ready" }]),
                ),
              }
            : {}),
        },
      });
      result.ready.push(entry.entryId);
      continue;
    }
    if (entry.packs) {
      const report = (status: PodEntryState) =>
        deps.report({ entryId: entry.entryId, status });
      const status = await installPacks({
        deps,
        entry,
        packs: entry.packs,
        report,
      }).catch((error: unknown): PodEntryState => ({
        state: "failed",
        reason: extractErrorMessage(error).slice(0, 500),
      }));
      await report(status);
      if (status.state === "failed") {
        result.failed.push({ entryId: entry.entryId, reason: status.reason });
        log(`Speech engine ${entry.entryId} failed: ${status.reason}`);
      } else {
        result.ready.push(entry.entryId);
        log(`Speech engine ${entry.entryId} installed.`);
      }
      continue;
    }
    let lastReport = 0;
    const now = deps.now ?? Date.now;
    await deps.report({
      entryId: entry.entryId,
      status: { state: "installing", progress: 0 },
    });
    try {
      await installEntry({
        deps,
        entry,
        setProgress: (fraction) => {
          if (now() - lastReport < 1000) return;
          lastReport = now();
          void deps
            .report({
              entryId: entry.entryId,
              status: { state: "installing", progress: fraction },
            })
            .catch(() => {});
        },
      });
      await deps.report({ entryId: entry.entryId, status: { state: "ready" } });
      result.ready.push(entry.entryId);
      log(`Speech engine ${entry.entryId} installed.`);
    } catch (error) {
      const reason = extractErrorMessage(error).slice(0, 500);
      result.failed.push({ entryId: entry.entryId, reason });
      await deps.report({
        entryId: entry.entryId,
        status: { state: "failed", reason },
      });
      log(`Speech engine ${entry.entryId} failed: ${reason}`);
    }
  }
  return result;
}
