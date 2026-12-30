import { createHash } from "node:crypto";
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
import { extractErrorMessage } from "@checkstack/common";
import type { StorageNamespaceDefinition } from "@checkstack/storage-backend-api";
import type { SpeechPlatform } from "@checkstack/voice-backend-api";
import type { SpeechInstallPins } from "../schema";
import { extractArchive, installDirectory } from "./archive";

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

export type PodEntryState =
  | { state: "installing"; progress: number | undefined }
  | { state: "ready" }
  | { state: "failed"; reason: string };

export interface DesiredEntry {
  entryId: string;
  pins: SpeechInstallPins;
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

async function readStamp({
  dir,
}: {
  dir: string;
}): Promise<string | undefined> {
  try {
    const parsed = JSON.parse(
      await readFile(path.join(dir, STAMP_FILE), "utf8"),
    ) as { stamp?: string };
    return parsed.stamp;
  } catch {
    return undefined;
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
      const source = artifact.sources[platform]!;
      const file = path.join(
        downloadsDirOf({ voiceDir }),
        `${source.sha256}.bin`,
      );
      // A hard link of this pod's own, so another pod removing the download
      // cannot take it away halfway.
      const own = path.join(staged, `.download-${source.sha256}`);
      for (let attempt = 0; !(await claimDownload({ file, own, source })); ) {
        if (++attempt > 3)
          throw new Error(
            "The downloaded file kept disappearing. It will be retried.",
          );
        await assertFreeSpace({ dir: staged, needed: source.size });
        await fetchArtifactFile({
          deps,
          source,
          file,
          onProgress: (received) =>
            setProgress(Math.min(1, (done + received) / total)),
        });
      }
      await rm(file, { force: true });
      if (artifact.kind === "file") {
        await rename(own, path.join(staged, artifact.fileName ?? artifact.id));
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
      done += source.size;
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
      await deps.report({ entryId: entry.entryId, status: { state: "ready" } });
      result.ready.push(entry.entryId);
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
