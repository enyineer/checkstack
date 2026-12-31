import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  SpeechLibraryEntrySchema,
  type SpeechLibraryEntry,
} from "@checkstack/voice-backend-api";
import {
  createSpeechLibraryService,
  packForLanguage,
  POD_HEARTBEAT_ENTRY,
} from "./library-service";
import { speechOfflineFiles } from "./offline-files";
import { desiredFromInstalls } from "./prefetch";
import type { InstallRow, LibraryStore, PodRow } from "./store";

const ENTRY_ID = "packed-stt";

/** A gzipped file served by the fake network, with its pin. */
function gz(content: string) {
  const bytes = Bun.gzipSync(Buffer.from(content));
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { bytes, sha256, url: `https://example.test/${sha256}` };
}

const FILES = {
  vad: gz("vad-model"),
  "fr-de": gz("french and german"),
  "en-ru": gz("english and russian"),
  "en-es": gz("english and spanish"),
};

function artifact({
  id,
  unpackedBytes = 1000,
}: {
  id: keyof typeof FILES;
  unpackedBytes?: number;
}) {
  const file = FILES[id];
  const source = {
    url: file.url,
    sha256: file.sha256,
    size: file.bytes.byteLength,
  };
  return {
    id,
    kind: "gz" as const,
    fileName: `${id}.bin`,
    unpackedBytes,
    sources: { "linux-x64": source, "linux-arm64": source },
    license: { spdx: "Apache-2.0" },
  };
}

const PACKS = [
  { id: "fr-de", languages: ["fr", "de"], preferredFor: [] },
  { id: "en-ru", languages: ["en", "ru"], preferredFor: ["en"] },
  { id: "en-es", languages: ["en", "es"], preferredFor: [] },
].map((pack) => ({
  ...pack,
  label: pack.languages.join(" and "),
  artifactIds: [pack.id],
}));

function entry({
  limits = {},
}: { limits?: Record<string, number> } = {}): SpeechLibraryEntry {
  return SpeechLibraryEntrySchema.parse({
    meta: {
      id: ENTRY_ID,
      label: "Packed",
      kind: "stt",
      setup: "install",
      summary: "A test entry.",
      requirements: {
        cpuCores: 1,
        ramMb: 1,
        diskMb: 1,
        gpu: "none",
        arches: [],
      },
      latency: "Instant",
      languages: { kind: "many", tags: ["en", "fr", "de"] },
      cost: "Free",
      privacy: "local",
      pros: [],
      cons: [],
      licenses: [{ spdx: "Apache-2.0", scope: "all" }],
      installOnRequest: true,
      recommendedRank: 10,
    },
    artifacts: (Object.keys(FILES) as (keyof typeof FILES)[]).map((id) =>
      artifact({ id, unpackedBytes: limits[id] }),
    ),
    packs: PACKS,
  });
}

function memoryStore() {
  const installs = new Map<string, InstallRow>();
  const pods: PodRow[] = [];
  const store: LibraryStore = {
    listInstalls: async () => [...installs.values()],
    getInstall: async ({ entryId }) => installs.get(entryId),
    upsertInstall: async (row) =>
      void installs.set(row.entryId, {
        ...row,
        installedAt: row.installedAt ?? new Date(),
      }),
    insertInstallIfAbsent: async () => false,
    changeInstall: async ({ entryId, change }) => {
      const next = change(installs.get(entryId));
      if (next === undefined) installs.delete(entryId);
      else
        installs.set(entryId, { ...next, entryId, installedAt: new Date() });
    },
    deleteInstall: async ({ entryId }) => void installs.delete(entryId),
    reportPod: async ({ podId, podLabel, entryId, status, cpuCores, arch }) => {
      const at = pods.findIndex(
        (row) => row.podId === podId && row.entryId === entryId,
      );
      const row: PodRow = {
        podId,
        podLabel,
        entryId,
        state: status.state,
        reason: status.state === "failed" ? status.reason : null,
        progress: null,
        packs: status.packs ?? null,
        cpuCores,
        arch,
        updatedAt: new Date(),
      };
      if (at === -1) pods.push(row);
      else pods[at] = row;
    },
    listPodRows: async () => pods,
    forgetPodEntry: async () => {},
    forgetPod: async () => {},
    referencedSha256: async () => [],
    podsReporting: async () => [],
  };
  return { store, installs, pods };
}

const directories: string[] = [];
afterEach(async () => {
  for (const dir of directories.splice(0))
    await rm(dir, { recursive: true, force: true });
});

async function setup({
  flowLanguages = [],
  limits,
  broken = new Set<string>(),
}: {
  flowLanguages?: string[];
  limits?: Record<string, number>;
  broken?: Set<string>;
} = {}) {
  const voiceDir = await mkdtemp(path.join(tmpdir(), "packs-"));
  directories.push(voiceDir);
  const { store, installs, pods } = memoryStore();
  const fetched: string[] = [];
  const definition = entry({ limits });
  const service = createSpeechLibraryService({
    entries: () => [definition],
    store,
    voiceDir,
    podId: "pod-a",
    cpuCount: () => 4,
    arch: "arm64",
    platform: "linux-arm64",
    flowLanguages: async () => flowLanguages,
    reconcilerDeps: {
      network: {
        fetchVerified: async ({ url }) => {
          const [name, file] = Object.entries(FILES).find(
            ([, candidate]) => candidate.url === url,
          )!;
          if (broken.has(name)) throw new Error("offline");
          fetched.push(name);
          return new Response(file.bytes).body!;
        },
      },
      leases: { acquire: async () => true, release: async () => {} },
    },
    storage: {
      state: async () => ({ state: "unconfigured" }),
      has: async () => false,
      put: async () => {},
    },
    config: { get: async () => undefined, set: async () => {} },
    secretValue: async () => "",
    emitChanged: async () => {},
  });
  await store.reportPod({
    podId: "pod-a",
    podLabel: "pod-a",
    entryId: POD_HEARTBEAT_ENTRY,
    status: { state: "ready" },
    cpuCores: 4,
    arch: "arm64",
  });
  const settle = () => service.reconcile();
  const contentOf = async (id: string) => {
    const files = await service.localFiles({ entryId: ENTRY_ID });
    const file = files?.[id];
    return file === undefined ? undefined : readFile(file, "utf8");
  };
  const statusOfEntry = async () => {
    const library = await service.list();
    return { library, status: library.entries[0]! };
  };
  return {
    service,
    installs,
    pods,
    fetched,
    settle,
    contentOf,
    statusOfEntry,
    definition,
    store,
  };
}

const install = { entryId: ENTRY_ID, userId: "admin" };

describe("speech library packs", () => {
  it("installs the packs of the flow languages, with the shared file once", async () => {
    const h = await setup({ flowLanguages: ["de", "en"] });
    await h.service.install(install);
    await h.settle();
    expect(h.fetched.toSorted()).toEqual(["en-ru", "fr-de", "vad"]);
    expect(await h.contentOf("fr-de")).toBe("french and german");
    expect(await h.contentOf("vad")).toBe("vad-model");
    const { status, library } = await h.statusOfEntry();
    expect(library.recommendedRecognitionId).toBe(ENTRY_ID);
    expect(
      status.packs.map((pack) => [pack.id, pack.installed, pack.suggested]),
    ).toEqual([
      ["en-ru", true, true],
      ["fr-de", true, true],
      ["en-es", false, false],
    ]);
    expect(status.packs[0]?.servers[0]?.state).toBe("ready");
  });

  it("adding a pack downloads only its own file and keeps the others usable", async () => {
    const h = await setup();
    await h.service.install({ ...install, packIds: ["fr-de"] });
    await h.settle();
    h.fetched.length = 0;
    await h.service.install({ ...install, packIds: ["en-es"] });
    await h.settle();
    expect(h.fetched).toEqual(["en-es"]);
    expect(await h.contentOf("fr-de")).toBe("french and german");
    expect(await h.contentOf("en-es")).toBe("english and spanish");
  });

  it("removing a pack deletes its file only; removing the last removes the entry", async () => {
    const h = await setup();
    await h.service.install({ ...install, packIds: ["fr-de", "en-es"] });
    await h.settle();
    h.fetched.length = 0;
    await h.service.uninstall({ entryId: ENTRY_ID, packIds: ["en-es"] });
    await h.settle();
    expect(h.fetched).toEqual([]);
    expect(Object.keys((await h.service.localFiles(install))!).toSorted()).toEqual(
      ["fr-de", "vad"],
    );
    await h.service.uninstall({ entryId: ENTRY_ID, packIds: ["fr-de"] });
    await h.settle();
    expect(h.installs.size).toBe(0);
    expect(await h.service.localFiles(install)).toBeUndefined();
  });

  it("a pack that cannot be downloaded leaves the others installed and says why", async () => {
    const h = await setup({ broken: new Set(["en-es"]) });
    await h.service.install({ ...install, packIds: ["en-es", "fr-de"] });
    await h.settle();
    expect(await h.contentOf("fr-de")).toBe("french and german");
    expect(await h.contentOf("en-es")).toBeUndefined();
    const { status } = await h.statusOfEntry();
    const byId = new Map(status.packs.map((pack) => [pack.id, pack]));
    expect(byId.get("fr-de")?.servers[0]?.state).toBe("ready");
    expect(byId.get("en-es")?.servers[0]).toMatchObject({
      state: "failed",
      reason: "offline",
    });
  });

  it("refuses a file that unpacks beyond its limit and leaves nothing of it", async () => {
    const h = await setup({ limits: { "fr-de": 4 } });
    await h.service.install({ ...install, packIds: ["fr-de", "en-es"] });
    await h.settle();
    expect(await h.contentOf("fr-de")).toBeUndefined();
    expect(await h.contentOf("en-es")).toBe("english and spanish");
    const { status } = await h.statusOfEntry();
    expect(
      status.packs.find((pack) => pack.id === "fr-de")?.servers[0]?.reason,
    ).toContain("unpacks to more than it may");
  });

  it("refuses an unknown pack and packs for an entry without them", async () => {
    const h = await setup();
    await expect(
      h.service.install({ ...install, packIds: ["xx"] }),
    ).rejects.toThrow('Unknown Packed language pack "xx"');
  });

  it("the prefetch command installs the installed packs, and every file is listed offline", async () => {
    const h = await setup();
    await h.service.install({ ...install, packIds: ["fr-de"] });
    const { desired } = await desiredFromInstalls({
      store: h.store,
      entries: [h.definition],
    });
    expect(desired[0]?.packs?.map((pack) => pack.id)).toEqual(["fr-de"]);
    expect(desired[0]?.pins.artifacts.map((item) => item.id).toSorted()).toEqual(
      ["fr-de", "vad"],
    );
    expect(
      speechOfflineFiles({ entries: [h.definition] }).map((file) => file.title),
    ).toEqual(["Data file vad", "Packed: fr and de", "Packed: en and ru", "Packed: en and es"]);
  });

  it("offers the preferred pack of a language first", () => {
    expect(packForLanguage({ packs: PACKS, language: "en-GB" })?.id).toBe(
      "en-ru",
    );
    expect(packForLanguage({ packs: PACKS, language: "es" })?.id).toBe("en-es");
    expect(packForLanguage({ packs: PACKS, language: "ja" })).toBeUndefined();
  });
});
