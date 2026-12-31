import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  SpeechLibraryEntrySchema,
  type SpeechLibraryEntry,
} from "@checkstack/voice-backend-api";
import { StorageIntegrityError } from "@checkstack/storage-backend-api";
import {
  createSpeechLibraryService,
  pinsOf,
  preferencesConfig,
  recommendedVariantOf,
  requirementIssues,
  type StoragePort,
} from "./library-service";
import type { InstallRow, LibraryStore, PodRow } from "./store";
import { stampOf } from "./reconciler";

function memoryStore() {
  const installs = new Map<string, InstallRow>();
  const pods: PodRow[] = [];
  const store = {
    listInstalls: async () => [...installs.values()],
    getInstall: async ({ entryId }) => installs.get(entryId),
    upsertInstall: async (row) =>
      void installs.set(row.entryId, {
        ...row,
        installedAt: row.installedAt ?? new Date(),
      }),
    insertInstallIfAbsent: async (row) => {
      if (installs.has(row.entryId)) return false;
      installs.set(row.entryId, {
        ...row,
        installedAt: row.installedAt ?? new Date(),
      });
      return true;
    },
    deleteInstall: async ({ entryId }) => void installs.delete(entryId),
    changeInstall: async ({ entryId, change }) => {
      const current = installs.get(entryId);
      const next = change(current);
      if (next === undefined) installs.delete(entryId);
      else
        installs.set(entryId, {
          ...next,
          entryId,
          installedAt: current?.installedAt ?? new Date(),
        });
    },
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
        progress:
          status.state === "installing" ? (status.progress ?? null) : null,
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
  } satisfies LibraryStore;
  return { store, installs, pods };
}

/** A shared storage that verifies like the real platform: a mismatch throws and stores nothing. */
function memoryStorage({
  state = { state: "ready" } as Awaited<ReturnType<StoragePort["state"]>>,
} = {}) {
  const objects = new Map<string, Uint8Array>();
  const port: StoragePort = {
    state: async () => state,
    has: async ({ sha256 }) => objects.has(sha256),
    put: async ({ sha256, size, body }) => {
      const bytes = new Uint8Array(await new Response(body).arrayBuffer());
      const digest = createHash("sha256").update(bytes).digest("hex");
      if (bytes.byteLength !== size || digest !== sha256) {
        throw new StorageIntegrityError({
          message:
            "The bytes written do not match the declared SHA-256 or size.",
        });
      }
      objects.set(sha256, bytes);
    },
  };
  return { port, objects };
}

// -- Test fixtures: the platform ships no entry, so the tests build small ones of every setup kind. ----------------

const LOCAL_ID = "local-tts";
const GPL_ID = "gpl-tts";
const MODEL_ID = "variant-stt";
const REMOTE_ID = "remote-stt";
const CLOUD_ID = "cloud-tts";
const CLOUD_BASE_URL = "https://api.cloud.example/v1";

/** A deterministic 64-hex pin that differs per seed. */
const pin = ({ seed, size }: { seed: number; size: number }) => ({
  url: `https://example.test/${seed}`,
  sha256: seed.toString(16).padStart(64, "0"),
  size,
});
const bothArches = (source: ReturnType<typeof pin>) => ({
  "linux-x64": source,
  "linux-arm64": source,
});

function entryMeta({
  id,
  kind = "tts",
  setup = "install",
  cpuCores = 1,
  arches = ["x64", "arm64"],
  spdx = "MIT",
  ...rest
}: {
  id: string;
  kind?: SpeechLibraryEntry["meta"]["kind"];
  setup?: SpeechLibraryEntry["meta"]["setup"];
  cpuCores?: number;
  arches?: string[];
  spdx?: string;
} & Partial<SpeechLibraryEntry["meta"]>): SpeechLibraryEntry["meta"] {
  return {
    id,
    label: id,
    kind,
    setup,
    summary: "A test entry.",
    requirements: { cpuCores, ramMb: 64, diskMb: 64, gpu: "none", arches },
    latency: "Instant",
    languages: { kind: "tags", tags: ["en"] },
    cost: "Free",
    privacy: "local",
    pros: [],
    cons: [],
    licenses: [{ spdx, scope: "engine" }],
    installOnRequest: true,
    ...rest,
  };
}

/** A local engine of two artifacts (a library and the engine), permissive. */
const LOCAL_ENTRY: SpeechLibraryEntry = {
  meta: entryMeta({ id: LOCAL_ID }),
  artifacts: [
    {
      id: "alsa-lib",
      kind: "apk",
      license: { spdx: "LGPL-2.1-or-later" },
      sources: bothArches(pin({ seed: 1, size: 500_000 })),
    },
    {
      id: "engine",
      kind: "apk",
      license: { spdx: "MIT" },
      sources: bothArches(pin({ seed: 2, size: 2_000_000 })),
    },
  ],
  layout: {
    binary: "usr/bin/local-tts",
    libraryDirs: ["usr/lib"],
    envPaths: {},
  },
};

/** A copyleft engine: it must be install-on-request and carry a notice the administrator acknowledges. */
const GPL_ENTRY: SpeechLibraryEntry = {
  meta: entryMeta({
    id: GPL_ID,
    spdx: "GPL-3.0-or-later",
    licenseNotice: "GPL-3.0 notice.",
  }),
  artifacts: [
    {
      id: "engine",
      kind: "tar.gz",
      license: { spdx: "GPL-3.0-or-later" },
      sources: bothArches(pin({ seed: 3, size: 900_000 })),
    },
  ],
  layout: { binary: "usr/bin/gpl-tts", libraryDirs: [], envPaths: {} },
};

/** A model with three alternative files; exactly ONE is installed. */
const MODEL_ENTRY: SpeechLibraryEntry = {
  meta: entryMeta({
    id: MODEL_ID,
    kind: "stt",
    cpuCores: 2,
    label: "Variant STT",
  }),
  artifacts: [
    {
      id: "model-small",
      kind: "file",
      fileName: "small.bin",
      license: { spdx: "MIT" },
      sources: bothArches(pin({ seed: 4, size: 487_601_967 })),
    },
    {
      id: "model-base",
      kind: "file",
      fileName: "base.bin",
      license: { spdx: "MIT" },
      sources: bothArches(pin({ seed: 5, size: 147_964_211 })),
    },
    {
      id: "model-tiny",
      kind: "file",
      fileName: "tiny.bin",
      license: { spdx: "MIT" },
      sources: bothArches(pin({ seed: 6, size: 77_704_715 })),
    },
  ],
  variants: [
    {
      artifactId: "model-small",
      label: "Small",
      description: "Most accurate.",
      minCpuCores: 4,
    },
    {
      artifactId: "model-base",
      label: "Base",
      description: "Balanced.",
      minCpuCores: 2,
    },
    {
      artifactId: "model-tiny",
      label: "Tiny",
      description: "Fastest.",
      minCpuCores: 0,
    },
  ],
};

/** A server of the administrator's own: no install, a saved connection. */
const REMOTE_ENTRY: SpeechLibraryEntry = {
  meta: entryMeta({
    id: REMOTE_ID,
    kind: "stt",
    setup: "self-hosted",
    cpuCores: 0,
    arches: [],
  }),
  artifacts: [],
  connection: {
    defaults: { baseUrl: "", model: "default-model", voice: "default-voice" },
    placeholders: {},
  },
};

/** A vendor API: its base URL is fixed so the key only ever goes there. */
const CLOUD_ENTRY: SpeechLibraryEntry = {
  meta: entryMeta({ id: CLOUD_ID, setup: "cloud", cpuCores: 0, arches: [] }),
  artifacts: [],
  connection: {
    fixedBaseUrl: CLOUD_BASE_URL,
    defaults: { baseUrl: CLOUD_BASE_URL, model: "m", voice: "v" },
    placeholders: {},
  },
};

/** A model voice entry like the ones engine plugins register: a model, a vocabulary and one file per voice. */
const KOKORO_ENTRY_ID = "voice-model";
const KITTEN_ENTRY_ID = "voice-model-2";
function voiceModel({
  id,
  voices,
}: {
  id: string;
  voices: string[];
}): SpeechLibraryEntry {
  const source = (n: number) => ({
    url: `https://example.com/${n}`,
    sha256: n.toString(16).padStart(64, "0"),
    size: 10,
  });
  const files = [
    "model",
    "tokenizer",
    ...voices.map((voice) => `voice-${voice}`),
  ];
  return {
    meta: {
      ...entryMeta({ id, spdx: "Apache-2.0" }),
      recommendedRank: id === KOKORO_ENTRY_ID ? 10 : undefined,
    },
    voices: voices.map((voice) => ({
      id: voice,
      label: voice,
      description: "d",
    })),
    artifacts: files.map((file, n) => ({
      id: file,
      kind: "file" as const,
      fileName: file,
      license: { spdx: "Apache-2.0" },
      sources: { "linux-x64": source(n + 1), "linux-arm64": source(n + 1) },
    })),
  };
}
const VOICE_MODELS = [
  voiceModel({
    id: KOKORO_ENTRY_ID,
    voices: ["af_heart", "af_bella", "af_nicole", "am_michael", "am_fenrir"],
  }),
  voiceModel({ id: KITTEN_ENTRY_ID, voices: ["eleanor", "grace"] }),
];

/**
 * A model with two language packs (Kokoro's English and Multilingual variants):
 * a variant is a set of voice files; the multilingual one also needs the GPL
 * entry (eSpeak NG in production).
 */
const PACK_ID = "pack-model";
const PACK_VOICES = [
  { id: "af_heart", language: "en-US" },
  { id: "bf_emma", language: "en-GB" },
  { id: "ef_dora", language: "es" },
  { id: "ff_siwis", language: "fr-FR" },
];
const PACK_ENTRY: SpeechLibraryEntry = {
  meta: {
    ...entryMeta({ id: PACK_ID, spdx: "Apache-2.0" }),
    languages: { kind: "tags", tags: ["en-US", "en-GB"] },
  },
  voices: PACK_VOICES.map((voice) => ({
    ...voice,
    label: voice.id,
    description: "d",
    artifactId: `voice-${voice.id}`,
  })),
  artifacts: ["model", ...PACK_VOICES.map((voice) => `voice-${voice.id}`)].map(
    (id, n) => ({
      id,
      kind: "file" as const,
      fileName: id,
      license: { spdx: "Apache-2.0" },
      sources: bothArches(pin({ seed: 100 + n, size: 10 })),
    }),
  ),
  variants: [
    {
      artifactId: "voice-af_heart",
      alsoArtifactIds: ["voice-bf_emma"],
      label: "English",
      description: "English voices.",
      minCpuCores: 0,
      languages: { kind: "tags", tags: ["en-US", "en-GB"] },
    },
    {
      artifactId: "voice-ef_dora",
      alsoArtifactIds: ["voice-af_heart", "voice-bf_emma", "voice-ff_siwis"],
      label: "Multilingual",
      description: "More languages.",
      minCpuCores: 0,
      requiresEntries: [GPL_ID],
      languages: { kind: "tags", tags: ["en-US", "en-GB", "es", "fr-FR"] },
      notice: "Uses the GPL program.",
    },
  ],
};

function setup({
  cpu = 8,
  storage = memoryStorage({
    state: { state: "unconfigured", message: "No large storage" },
  }).port,
  testerOf,
  voiceDir = "/nonexistent",
  entryDefaultSpeed,
  entrySpeedByLanguage,
}: {
  entrySpeedByLanguage?: Record<string, number>;
  voiceDir?: string;
  entryDefaultSpeed?: number;
  cpu?: number;
  storage?: StoragePort;
  testerOf?: Parameters<typeof createSpeechLibraryService>[0]["testerOf"];
} = {}) {
  const { store, installs, pods } = memoryStore();
  const configRows = new Map<string, unknown>();
  let changed = 0;
  const service = createSpeechLibraryService({
    entries: () => [
      {
        ...LOCAL_ENTRY,
        ...(entryDefaultSpeed === undefined
          ? {}
          : { defaultSpeed: entryDefaultSpeed }),
        ...(entrySpeedByLanguage
          ? { defaultSpeedByLanguage: entrySpeedByLanguage }
          : {}),
      },
      GPL_ENTRY,
      MODEL_ENTRY,
      REMOTE_ENTRY,
      CLOUD_ENTRY,
      ...VOICE_MODELS,
      PACK_ENTRY,
    ],
    store,
    voiceDir,
    podId: "pod-a",
    podLabel: "pod-a",
    cpuCount: () => cpu,
    speedRangeOf: ({ entryId }) =>
      entryId === KOKORO_ENTRY_ID || entryId === LOCAL_ID
        ? { min: 0.7, max: 1.3 }
        : undefined,
    arch: "arm64",
    platform: "linux-arm64",
    reconcilerDeps: {
      network: {
        fetchVerified: async () => {
          throw new Error("offline");
        },
      },
      leases: { acquire: async () => true, release: async () => {} },
    },
    storage,
    config: {
      get: async ({ id }: { id: string }) => configRows.get(id) as never,
      set: async ({ id, data }: { id: string; data: unknown }) =>
        void configRows.set(id, data),
    },
    secretValue: async ({ name }) => `value-of-${name}`,
    testerOf,
    emitChanged: async () => void (changed += 1),
  });
  return {
    service,
    configRows,
    installs,
    pods,
    changed: () => changed,
    reconciles: () => changed,
  };
}

describe("requirementIssues", () => {
  const modelMeta = MODEL_ENTRY.meta;
  it("passes a capable server and names what fails", () => {
    expect(
      requirementIssues({ meta: modelMeta, cpuCores: 4, arch: "arm64" }),
    ).toEqual([]);
    expect(
      requirementIssues({ meta: modelMeta, cpuCores: 1, arch: "arm64" }),
    ).toEqual(["Needs 2 CPU cores, this server has 1."]);
    expect(
      requirementIssues({
        meta: LOCAL_ENTRY.meta,
        cpuCores: 2,
        arch: "riscv64",
      })[0],
    ).toContain("Runs on x64 and arm64");
  });
  it("a remote entry has no local requirements", () => {
    const remote = REMOTE_ENTRY.meta;
    expect(
      requirementIssues({ meta: remote, cpuCores: 1, arch: "mips" }),
    ).toEqual([]);
  });
});

describe("speech library service", () => {
  it("installing a permissive entry only writes the desired state, with pinned artifacts", async () => {
    const { service, installs, changed } = setup();
    await service.install({
      entryId: LOCAL_ID,
      userId: "admin",
      acknowledgeLicense: true,
    });
    const row = installs.get(LOCAL_ID)!;
    expect(row.installedBy).toBe("admin");
    expect(row.pins.artifacts.map((artifact) => artifact.id)).toEqual([
      "alsa-lib",
      "engine",
    ]);
    expect(row.pins.artifacts[1]?.sources["linux-arm64"]?.sha256).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(changed()).toBe(1);
  });

  it("a GPL entry cannot be installed without the license acknowledgement, and who accepted it is recorded", async () => {
    const { service, installs } = setup();
    await expect(
      service.install({ entryId: GPL_ID, userId: "admin" }),
    ).rejects.toThrow(/license acknowledged/);
    expect(installs.has(GPL_ID)).toBe(false);
    await service.install({
      entryId: GPL_ID,
      userId: "admin",
      acknowledgeLicense: true,
    });
    const row = installs.get(GPL_ID)!;
    expect(row.licenseAcknowledgedBy).toBe("admin");
    expect(row.licenseAcknowledgedAt).toBeInstanceOf(Date);
  });

  it("uninstall deletes the row", async () => {
    const { service, installs } = setup();
    await service.install({
      entryId: LOCAL_ID,
      userId: "a",
      acknowledgeLicense: true,
    });
    await service.uninstall({ entryId: LOCAL_ID });
    expect(installs.size).toBe(0);
  });

  it("a connection entry cannot be 'installed' and an unknown entry is refused", async () => {
    const { service } = setup();
    await expect(
      service.install({ entryId: REMOTE_ID, userId: "a" }),
    ).rejects.toThrow(/Configure it instead/);
    await expect(
      service.install({ entryId: "nope", userId: "a" }),
    ).rejects.toThrow(/Unknown speech library entry/);
  });

  it("the cloud entry's base URL is fixed: a caller cannot send the OpenAI key elsewhere", async () => {
    const { service } = setup();
    await service.configureRemote({
      entryId: CLOUD_ID,
      userId: "a",
      settings: {
        baseUrl: "https://evil.example/v1",
        model: "m",
        voice: "v",
        apiKeySecretName: "cloud-key",
      },
    });
    expect((await service.connectionOf({ entryId: CLOUD_ID }))?.baseUrl).toBe(
      CLOUD_BASE_URL,
    );
    expect((await service.connectionOf({ entryId: CLOUD_ID }))?.apiKey).toBe(
      "value-of-cloud-key",
    );
  });

  it("a saved connection falls back to the entry's declared defaults for blank values", async () => {
    const { service } = setup();
    expect(await service.connectionOf({ entryId: REMOTE_ID })).toBeUndefined();
    await service.configureRemote({
      entryId: REMOTE_ID,
      userId: "a",
      settings: {
        baseUrl: "https://stt.example",
        model: "",
        voice: "",
        apiKeySecretName: null,
      },
    });
    expect(await service.connectionOf({ entryId: REMOTE_ID })).toEqual({
      baseUrl: "https://stt.example",
      model: "default-model",
      voice: "default-voice",
      apiKey: undefined,
    });
    await expect(
      service.configureRemote({
        entryId: LOCAL_ID,
        userId: "a",
        settings: {
          baseUrl: "x",
          model: "",
          voice: "",
          apiKeySecretName: null,
        },
      }),
    ).rejects.toThrow(/no connection settings/);
  });

  it("a second save keeps every setting it does not name", async () => {
    const { service } = setup();
    await service.configureRemote({
      entryId: REMOTE_ID,
      userId: "a",
      settings: { baseUrl: "https://stt.example", model: "m1", voice: "v1", apiKeySecretName: "cloud-key" },
    });
    await service.configureRemote({
      entryId: REMOTE_ID,
      userId: "a",
      settings: { model: "m2" },
    });
    expect(await service.connectionOf({ entryId: REMOTE_ID })).toEqual({
      baseUrl: "https://stt.example",
      model: "m2",
      voice: "v1",
      apiKey: "value-of-cloud-key",
    });
  });

  it("the first save of a self-hosted server needs a base URL", async () => {
    const { service } = setup();
    await expect(
      service.configureRemote({ entryId: REMOTE_ID, userId: "a", settings: { model: "m" } }),
    ).rejects.toThrow(/Set the base URL/);
  });

  it("tests a connection with the tester the plugin registered, reading the key secret and reporting ok", async () => {
    const seen: unknown[] = [];
    const { service } = setup({
      testerOf: ({ entryId }) =>
        entryId === REMOTE_ID
          ? async ({ connection }) => {
              seen.push(connection);
              return { ok: true, message: "reachable" };
            }
          : undefined,
    });
    const result = await service.testRemote({
      entryId: REMOTE_ID,
      settings: { baseUrl: "https://stt.example", apiKeySecretName: "stt-key" },
    });
    expect(result).toMatchObject({ ok: true, message: "reachable" });
    expect(seen).toEqual([
      {
        baseUrl: "https://stt.example",
        model: "default-model",
        voice: "default-voice",
        apiKey: "value-of-stt-key",
      },
    ]);
    expect(
      await service.testRemote({ entryId: REMOTE_ID, settings: {} }),
    ).toMatchObject({
      ok: false,
      message: "Enter the server's base URL first.",
    });
    expect(await service.testRemote({ entryId: CLOUD_ID })).toMatchObject({
      ok: false,
      message: expect.stringContaining("no connection test"),
    });
  });

  it("lists every pod with its requirement check and its state per entry", async () => {
    const { service, pods } = setup({ cpu: 1 });
    pods.push(
      {
        podId: "pod-a",
        podLabel: "pod-a",
        entryId: "__pod__",
        state: "ready",
        reason: null,
        progress: null,
        cpuCores: 1,
        arch: "arm64",
        updatedAt: new Date(),
      },
      {
        podId: "pod-b",
        podLabel: "pod-b",
        entryId: "__pod__",
        state: "ready",
        reason: null,
        progress: null,
        cpuCores: 8,
        arch: "x64",
        updatedAt: new Date(),
      },
      {
        podId: "pod-b",
        podLabel: "pod-b",
        entryId: LOCAL_ID,
        state: "installing",
        reason: null,
        progress: 0.4,
        cpuCores: 8,
        arch: "x64",
        updatedAt: new Date(),
      },
    );
    const library = await service.list();
    const modelEntry = library.entries.find(
      (entry) => entry.meta.id === MODEL_ID,
    )!;
    expect(
      modelEntry.pods.map((pod) => [pod.label, pod.meetsRequirements]),
    ).toEqual([
      ["pod-a", false],
      ["pod-b", true],
    ]);
    const local = library.entries.find((entry) => entry.meta.id === LOCAL_ID)!;
    expect(local.pods.find((pod) => pod.label === "pod-b")).toMatchObject({
      state: "installing",
      progress: 0.4,
    });
    expect(local.pods.find((pod) => pod.label === "pod-a")?.state).toBe(
      "not_installed",
    );
    expect(library.storage.state).toBe("unconfigured");
  });

  it("defaults resolve per locale, falling back to the language and then the default", async () => {
    const { service } = setup();
    await service.setPreferences({
      tts: { default: LOCAL_ID, byLocale: { de: GPL_ID, "pt-BR": GPL_ID } },
    });
    expect(await service.preferredEntry({ kind: "tts", locale: "de-AT" })).toBe(
      GPL_ID,
    );
    expect(await service.preferredEntry({ kind: "tts", locale: "pt-BR" })).toBe(
      GPL_ID,
    );
    expect(await service.preferredEntry({ kind: "tts", locale: "en" })).toBe(
      LOCAL_ID,
    );
    expect(
      await service.preferredEntry({ kind: "stt", locale: "en" }),
    ).toBeUndefined();
  });
});

describe("an entry with variants installs exactly one of them", () => {
  const modelEntry = MODEL_ENTRY;

  it("an install holds exactly ONE model, the recommended one for this server by default", async () => {
    const big = setup({ cpu: 8 });
    await big.service.install({ entryId: MODEL_ID, userId: "admin" });
    expect(
      big.installs.get(MODEL_ID)!.pins.artifacts.map((artifact) => artifact.id),
    ).toEqual(["model-small"]);
    const small = setup({ cpu: 2 });
    await small.service.install({ entryId: MODEL_ID, userId: "admin" });
    expect(
      small.installs
        .get(MODEL_ID)!
        .pins.artifacts.map((artifact) => artifact.id),
    ).toEqual(["model-base"]);
  });

  it("installs the model the administrator picks, switches by installing another one, and refuses an unknown one", async () => {
    const { service, installs } = setup();
    await service.install({
      entryId: MODEL_ID,
      userId: "admin",
      variantId: "model-tiny",
    });
    expect(
      installs.get(MODEL_ID)!.pins.artifacts.map((artifact) => artifact.id),
    ).toEqual(["model-tiny"]);
    await service.install({
      entryId: MODEL_ID,
      userId: "admin",
      variantId: "model-base",
    });
    expect(
      installs.get(MODEL_ID)!.pins.artifacts.map((artifact) => artifact.id),
    ).toEqual(["model-base"]);
    await expect(
      service.install({
        entryId: MODEL_ID,
        userId: "admin",
        variantId: "model-huge",
      }),
    ).rejects.toThrow(/Unknown Variant STT variant/);
    await expect(
      service.install({
        entryId: LOCAL_ID,
        userId: "admin",
        acknowledgeLicense: true,
        variantId: "x",
      }),
    ).rejects.toThrow(/no variants/);
  });

  it("lists the variants with the installed one selected and the recommended one marked", async () => {
    const { service } = setup({ cpu: 2 });
    await service.install({
      entryId: MODEL_ID,
      userId: "admin",
      variantId: "model-tiny",
    });
    const status = (await service.list()).entries.find(
      (entry) => entry.meta.id === MODEL_ID,
    )!;
    expect(status.installed).toBe(true);
    expect(
      status.variants.map((variant) => [
        variant.id,
        variant.selected,
        variant.recommended,
      ]),
    ).toEqual([
      ["model-small", false, false],
      ["model-base", false, true],
      ["model-tiny", true, false],
    ]);
    expect(status.downloadBytes).toBe(77_704_715);
  });

  it("uninstall removes the install row like any other entry", async () => {
    const { service, installs } = setup();
    await service.install({ entryId: MODEL_ID, userId: "admin" });
    await service.uninstall({ entryId: MODEL_ID });
    expect(installs.has(MODEL_ID)).toBe(false);
  });

  it("pinsOf keeps the artifacts that are not alternatives and recommendedVariantOf picks the first that fits", () => {
    expect(
      pinsOf({ entry: modelEntry, variantId: "model-base" }).artifacts,
    ).toHaveLength(1);
    expect(pinsOf({ entry: LOCAL_ENTRY }).artifacts).toHaveLength(2);
    const variants = modelEntry.variants!;
    expect(recommendedVariantOf({ variants, cpuCount: 4 })?.artifactId).toBe(
      "model-small",
    );
    expect(recommendedVariantOf({ variants, cpuCount: 3 })?.artifactId).toBe(
      "model-base",
    );
    expect(recommendedVariantOf({ variants: [], cpuCount: 3 })).toBeUndefined();
  });
});

describe("upload of a pinned file (an air-gapped install)", () => {
  const local = LOCAL_ENTRY;
  const pinned = LOCAL_ENTRY.artifacts[1]!.sources["linux-arm64"]!;
  /** Bytes whose SHA-256 equals the pin are not available; the unit test pins its own file instead. */
  const bytes = new TextEncoder().encode("a pinned file");
  const sha = createHash("sha256").update(bytes).digest("hex");
  const entry = {
    ...LOCAL_ENTRY,
    artifacts: [
      {
        ...LOCAL_ENTRY.artifacts[1]!,
        sources: {
          "linux-arm64": {
            url: "https://example.test/f.apk",
            sha256: sha,
            size: bytes.byteLength,
          },
          "linux-x64": {
            url: "https://example.test/f.apk",
            sha256: sha,
            size: bytes.byteLength,
          },
        },
      },
    ],
  };
  const stream = (data: Uint8Array) =>
    new Response(data as BodyInit).body as ReadableStream<Uint8Array>;

  function setupUpload({ storage = memoryStorage() } = {}) {
    const events: string[] = [];
    const { store } = memoryStore();
    const service = createSpeechLibraryService({
      entries: () => [entry],
      store,
      voiceDir: "/nonexistent",
      podId: "pod-a",
      cpuCount: () => 2,
      platform: "linux-arm64",
      reconcilerDeps: {
        network: {
          fetchVerified: async () => {
            throw new Error("offline");
          },
        },
        leases: { acquire: async () => true, release: async () => {} },
      },
      storage: storage.port,
      config: { get: async () => undefined as never, set: async () => {} },
      secretValue: async () => "",
      emitChanged: async () => void events.push("changed"),
    });
    return { service, storage, events };
  }

  it("accepts the right file, stores it under its checksum and announces the change", async () => {
    const { service, storage, events } = setupUpload();
    expect(
      await service.acceptUpload({
        entryId: LOCAL_ID,
        sha256: sha,
        contentLength: bytes.byteLength,
        body: stream(bytes),
      }),
    ).toEqual({ stored: true });
    expect(storage.objects.get(sha)).toEqual(bytes);
    expect(events).toEqual(["changed"]);
    const status = (await service.list()).entries[0]!;
    expect(status.files.map((file) => [file.sha256, file.uploaded])).toEqual([
      [sha, true],
    ]);
  });

  it("rejects a file whose checksum does not match and stores nothing", async () => {
    const { service, storage, events } = setupUpload();
    const wrong = new TextEncoder().encode("a PINNED file");
    expect(wrong.byteLength).toBe(bytes.byteLength);
    await expect(
      service.acceptUpload({
        entryId: LOCAL_ID,
        sha256: sha,
        contentLength: wrong.byteLength,
        body: stream(wrong),
      }),
    ).rejects.toThrow(/its checksum or size is different/);
    expect(storage.objects.size).toBe(0);
    expect(events).toEqual([]);
  });

  it("rejects a checksum the entry does not pin, and a declared size that differs from the pin, before reading", async () => {
    const { service, storage } = setupUpload();
    await expect(
      service.acceptUpload({
        entryId: LOCAL_ID,
        sha256: "f".repeat(64),
        contentLength: 1,
        body: stream(bytes),
      }),
    ).rejects.toThrow(/not one of the files/);
    await expect(
      service.acceptUpload({
        entryId: LOCAL_ID,
        sha256: sha,
        contentLength: bytes.byteLength + 1,
        body: stream(bytes),
      }),
    ).rejects.toThrow(/not the right file: it has \d+ bytes/);
    expect(storage.objects.size).toBe(0);
  });

  it("needs large-file storage and says where to configure it", async () => {
    const { service } = setupUpload({
      storage: memoryStorage({
        state: {
          state: "unconfigured",
          message:
            "No large-file storage is configured. An administrator can set it up in Settings > Platform > Storage.",
        },
      }),
    });
    await expect(
      service.acceptUpload({
        entryId: LOCAL_ID,
        sha256: sha,
        contentLength: bytes.byteLength,
        body: stream(bytes),
      }),
    ).rejects.toThrow(/Settings > Platform > Storage/);
  });

  it("a file that is already stored is not stored twice", async () => {
    const { service } = setupUpload();
    await service.acceptUpload({
      entryId: LOCAL_ID,
      sha256: sha,
      contentLength: bytes.byteLength,
      body: stream(bytes),
    });
    expect(
      await service.acceptUpload({
        entryId: LOCAL_ID,
        sha256: sha,
        contentLength: bytes.byteLength,
        body: stream(bytes),
      }),
    ).toEqual({ stored: false });
  });

  it("the pinned sizes are what the upload compares against", () => {
    expect(pinned.size).toBe(2_000_000);
  });
});

describe("model voices (Kokoro, Kitten)", () => {
  it("installs the model and every voice file, with no alternatives to choose between", async () => {
    const { service, installs } = setup();
    await service.install({ entryId: KOKORO_ENTRY_ID, userId: "admin" });
    const ids = installs
      .get(KOKORO_ENTRY_ID)!
      .pins.artifacts.map((artifact) => artifact.id);
    expect(ids).toEqual([
      "model",
      "tokenizer",
      "voice-af_heart",
      "voice-af_bella",
      "voice-af_nicole",
      "voice-am_michael",
      "voice-am_fenrir",
    ]);
    await expect(
      service.install({
        entryId: KOKORO_ENTRY_ID,
        userId: "admin",
        variantId: "x",
      }),
    ).rejects.toThrow(/no variants/);
  });

  it("lists the voices with the first one selected until another is chosen, and switching downloads nothing", async () => {
    const { service, installs, changed } = setup();
    await service.install({ entryId: KOKORO_ENTRY_ID, userId: "admin" });
    const before = JSON.stringify(installs.get(KOKORO_ENTRY_ID)!.pins);
    const voicesOf = async (entryId: string) =>
      (await service.list()).entries.find((entry) => entry.meta.id === entryId)!
        .voices;
    expect(
      (await voicesOf(KOKORO_ENTRY_ID))
        .filter((voice) => voice.selected)
        .map((voice) => voice.id),
    ).toEqual(["af_heart"]);
    expect(await service.selectedVoice({ entryId: KOKORO_ENTRY_ID })).toBe(
      "af_heart",
    );

    await service.setVoice({ entryId: KOKORO_ENTRY_ID, voiceId: "am_michael" });
    expect(
      (await voicesOf(KOKORO_ENTRY_ID))
        .filter((voice) => voice.selected)
        .map((voice) => voice.id),
    ).toEqual(["am_michael"]);
    expect(await service.selectedVoice({ entryId: KOKORO_ENTRY_ID })).toBe(
      "am_michael",
    );
    // The other model keeps its own choice, and the installed files did not change.
    expect(await service.selectedVoice({ entryId: KITTEN_ENTRY_ID })).toBe(
      "eleanor",
    );
    expect(JSON.stringify(installs.get(KOKORO_ENTRY_ID)!.pins)).toBe(before);
    expect(changed()).toBe(2);
  });

  it("refuses a voice the model does not have, and an entry without voices has none", async () => {
    const { service } = setup();
    await expect(
      service.setVoice({ entryId: KOKORO_ENTRY_ID, voiceId: "zz_nobody" }),
    ).rejects.toThrow(/no voice/);
    await expect(
      service.setVoice({ entryId: LOCAL_ID, voiceId: "nobody" }),
    ).rejects.toThrow(/no voice/);
    expect(await service.selectedVoice({ entryId: LOCAL_ID })).toBeUndefined();
    expect(
      (await service.list()).entries.find(
        (entry) => entry.meta.id === LOCAL_ID,
      )!.voices,
    ).toEqual([]);
  });

  it("setting the defaults keeps the chosen voices", async () => {
    const { service } = setup();
    await service.setVoice({ entryId: KOKORO_ENTRY_ID, voiceId: "af_bella" });
    await service.setPreferences({
      tts: { default: KOKORO_ENTRY_ID, byLocale: {} },
    });
    expect(await service.selectedVoice({ entryId: KOKORO_ENTRY_ID })).toBe(
      "af_bella",
    );
    expect(await service.preferredEntry({ kind: "tts", locale: "en" })).toBe(
      KOKORO_ENTRY_ID,
    );
  });

  it("the recommended voice is the entry with the highest declared rank, not a hardcoded id", async () => {
    const { service } = setup();
    expect((await service.list()).recommendedVoiceId).toBe(KOKORO_ENTRY_ID);
  });

  it("an entry that is not installed here has no local files", async () => {
    const { service } = setup();
    expect(
      await service.localFiles({ entryId: KOKORO_ENTRY_ID }),
    ).toBeUndefined();
  });
});

describe("language packs: variants that are a set of files and need another entry", () => {
  const statusOf = async ({
    service,
    entryId = PACK_ID,
  }: {
    service: ReturnType<typeof setup>["service"];
    entryId?: string;
  }) =>
    (await service.list()).entries.find((entry) => entry.meta.id === entryId)!;

  it("before an install it shows the default variant: its voices and its languages", async () => {
    const { service } = setup();
    const status = await statusOf({ service });
    expect(status.voices.map((voice) => voice.id)).toEqual([
      "af_heart",
      "bf_emma",
    ]);
    expect(status.meta.languages).toEqual({
      kind: "tags",
      tags: ["en-US", "en-GB"],
    });
    expect(status.variants.map((variant) => variant.label)).toEqual([
      "English",
      "Multilingual",
    ]);
    const multilingual = status.variants[1]!;
    expect(multilingual.requires).toEqual([GPL_ID]);
    expect(multilingual.notice).toBe("Uses the GPL program.");
    expect(multilingual.licenseNotice).toBe("GPL-3.0 notice.");
    expect(multilingual.sizeBytes).toBe(40);
    expect(status.variants[0]!.licenseNotice).toBeNull();
  });

  it("the multilingual variant installs the entry it requires, needs the license acknowledged and records it", async () => {
    const { service, installs } = setup();
    await expect(
      service.install({
        entryId: PACK_ID,
        userId: "admin",
        variantId: "voice-ef_dora",
      }),
    ).rejects.toThrow(/license acknowledged/);
    expect(installs.has(PACK_ID)).toBe(false);
    expect(installs.has(GPL_ID)).toBe(false);
    await service.install({
      entryId: PACK_ID,
      userId: "admin",
      variantId: "voice-ef_dora",
      acknowledgeLicense: true,
    });
    expect(installs.has(GPL_ID)).toBe(true);
    expect(installs.get(GPL_ID)!.licenseAcknowledgedBy).toBe("admin");
    // The pack row holds the model and the whole multilingual set, the GPL files are the other entry's.
    expect(
      installs.get(PACK_ID)!.pins.artifacts.map((artifact) => artifact.id),
    ).toEqual([
      "model",
      "voice-af_heart",
      "voice-bf_emma",
      "voice-ef_dora",
      "voice-ff_siwis",
    ]);
  });

  it("the English variant needs no license and installs nothing else", async () => {
    const { service, installs } = setup();
    await service.install({ entryId: PACK_ID, userId: "admin" });
    expect(installs.has(GPL_ID)).toBe(false);
    expect(
      installs.get(PACK_ID)!.pins.artifacts.map((artifact) => artifact.id),
    ).toEqual(["model", "voice-af_heart", "voice-bf_emma"]);
  });

  it("voices and languages follow the installed variant; the English install does not show the other languages", async () => {
    const { service } = setup();
    await service.install({ entryId: PACK_ID, userId: "admin" });
    let status = await statusOf({ service });
    expect(status.voices.map((voice) => voice.language)).toEqual([
      "en-US",
      "en-GB",
    ]);
    expect(status.variants.map((variant) => variant.selected)).toEqual([
      true,
      false,
    ]);
    await service.install({
      entryId: PACK_ID,
      userId: "admin",
      variantId: "voice-ef_dora",
      acknowledgeLicense: true,
    });
    status = await statusOf({ service });
    expect(status.voices.map((voice) => voice.language)).toEqual([
      "en-US",
      "en-GB",
      "es",
      "fr-FR",
    ]);
    expect(status.meta.languages).toEqual({
      kind: "tags",
      tags: ["en-US", "en-GB", "es", "fr-FR"],
    });
    // The larger set contains the smaller: the multilingual variant is the one in use.
    expect(status.variants.map((variant) => variant.selected)).toEqual([
      false,
      true,
    ]);
    await service.setVoice({ entryId: PACK_ID, voiceId: "ef_dora" });
    expect(await service.selectedVoice({ entryId: PACK_ID })).toBe("ef_dora");
  });

  it("a voice of a pack that is not installed cannot be chosen", async () => {
    const { service } = setup();
    await service.install({ entryId: PACK_ID, userId: "admin" });
    await expect(
      service.setVoice({ entryId: PACK_ID, voiceId: "ef_dora" }),
    ).rejects.toThrow(/no voice/);
  });

  it("the required entry cannot be uninstalled while the variant uses it, and can after switching back", async () => {
    const { service, installs } = setup();
    await service.install({
      entryId: PACK_ID,
      userId: "admin",
      variantId: "voice-ef_dora",
      acknowledgeLicense: true,
    });
    await expect(service.uninstall({ entryId: GPL_ID })).rejects.toThrow(
      /Multilingual\) uses gpl-tts/,
    );
    expect(installs.has(GPL_ID)).toBe(true);
    await service.install({ entryId: PACK_ID, userId: "admin" });
    await service.uninstall({ entryId: GPL_ID });
    expect(installs.has(GPL_ID)).toBe(false);
  });

  it("an install made before a pack gained voices keeps working: only the voices it holds are offered", async () => {
    const { service, installs } = setup();
    await service.install({ entryId: PACK_ID, userId: "admin" });
    const row = installs.get(PACK_ID)!;
    installs.set(PACK_ID, {
      ...row,
      pins: {
        artifacts: row.pins.artifacts.filter(
          (artifact) => artifact.id !== "voice-bf_emma",
        ),
      },
    });
    const status = await statusOf({ service });
    expect(status.voices.map((voice) => voice.id)).toEqual(["af_heart"]);
    expect(status.variants[0]!.selected).toBe(true);
  });

  it("an entry that names a missing artifact is refused by the contract", () => {
    const broken = {
      ...PACK_ENTRY,
      variants: [
        {
          ...PACK_ENTRY.variants![0]!,
          alsoArtifactIds: ["voice-nobody"],
        },
      ],
    };
    expect(SpeechLibraryEntrySchema.safeParse(broken).success).toBe(false);
    expect(SpeechLibraryEntrySchema.safeParse(PACK_ENTRY).success).toBe(true);
  });
});

describe("speaking speed", () => {
  const statusOfEntry = async (
    service: ReturnType<typeof setup>["service"],
    entryId: string,
  ) => {
    const { entries } = await service.list();
    return entries.find((entry) => entry.meta.id === entryId)!;
  };

  it("parses preferences stored before speeds existed", async () => {
    const before = {
      tts: { default: null, byLocale: {} },
      stt: { default: null, byLocale: {} },
      voices: { [KOKORO_ENTRY_ID]: "af_bella" },
    };
    expect(await preferencesConfig.parse({ version: 1, data: before })).toEqual({
      ...before,
      speeds: {},
    });
  });

  it("keeps a speed for each voice, without forgetting the voice", async () => {
    const { service, changed } = setup();
    await service.setVoice({ entryId: KOKORO_ENTRY_ID, voiceId: "af_bella" });
    await service.setSpeed({ entryId: KOKORO_ENTRY_ID, speed: 0.8 });
    await service.setSpeed({
      entryId: KOKORO_ENTRY_ID,
      voiceId: "af_nicole",
      speed: 1.2,
    });
    // Without a voice: the selected one.
    const speedOf = (voiceId?: string) =>
      service.speedOf({ entryId: KOKORO_ENTRY_ID, voiceId });
    expect(await speedOf()).toBe(0.8);
    expect(await speedOf("af_bella")).toBe(0.8);
    expect(await speedOf("af_nicole")).toBe(1.2);
    expect(await speedOf("af_heart")).toBeUndefined();
    const status = await statusOfEntry(service, KOKORO_ENTRY_ID);
    expect(status.speedRange).toEqual({ min: 0.7, max: 1.3 });
    expect(status.speed).toBe(0.8);
    expect(status.voices.map((voice) => [voice.id, voice.speed])).toEqual([
      ["af_heart", 1],
      ["af_bella", 0.8],
      ["af_nicole", 1.2],
      ["am_michael", 1],
      ["am_fenrir", 1],
    ]);
    expect(changed()).toBe(3);
  });

  it("keeps the speed of an entry without voices", async () => {
    const { service } = setup();
    await service.setSpeed({ entryId: LOCAL_ID, speed: 0.9 });
    expect(await service.speedOf({ entryId: LOCAL_ID })).toBe(0.9);
    const status = await statusOfEntry(service, LOCAL_ID);
    expect(status.speed).toBe(0.9);
  });

  it("refuses a speed outside the range, a voice it does not have and an engine that cannot", async () => {
    const { service, changed } = setup();
    await expect(
      service.setSpeed({ entryId: KOKORO_ENTRY_ID, speed: 2 }),
    ).rejects.toThrow("Choose a speed between 70 % and 130 %.");
    await expect(
      service.setSpeed({
        entryId: KOKORO_ENTRY_ID,
        voiceId: "nobody",
        speed: 0.9,
      }),
    ).rejects.toThrow('has no voice "nobody"');
    await expect(
      service.setSpeed({ entryId: CLOUD_ID, speed: 0.9 }),
    ).rejects.toThrow(`The speed of "${CLOUD_ID}" cannot be changed.`);
    expect(changed()).toBe(0);
    expect((await statusOfEntry(service, CLOUD_ID)).speedRange).toBeNull();
  });

  it("uses the recommended speed of a voice until one is set", async () => {
    const entry: SpeechLibraryEntry = {
      ...voiceModel({ id: "quick", voices: ["fast_one"] }),
      voices: [
        { id: "fast_one", label: "f", description: "d", defaultSpeed: 0.9 },
      ],
    };
    const { store } = memoryStore();
    const rows = new Map<string, unknown>();
    const service = createSpeechLibraryService({
      entries: () => [entry],
      store,
      voiceDir: "/nonexistent",
      podId: "pod-a",
      cpuCount: () => 8,
      platform: "linux-arm64",
      speedRangeOf: () => ({ min: 0.7, max: 1.3 }),
      reconcilerDeps: {
        network: {
          fetchVerified: async () => {
            throw new Error("offline");
          },
        },
        leases: { acquire: async () => true, release: async () => {} },
      },
      storage: memoryStorage().port,
      config: {
        get: async ({ id }: { id: string }) => rows.get(id) as never,
        set: async ({ id, data }: { id: string; data: unknown }) =>
          void rows.set(id, data),
      },
      secretValue: async () => "",
      emitChanged: async () => {},
    });
    expect(await service.speedOf({ entryId: "quick" })).toBe(0.9);
    expect((await statusOfEntry(service, "quick")).voices[0]!.speed).toBe(0.9);
    await service.setSpeed({ entryId: "quick", speed: 1 });
    expect(await service.speedOf({ entryId: "quick" })).toBe(1);
  });

  it("reports defaults by language until a speed is saved, which then wins for all", async () => {
    const { service } = setup({ entrySpeedByLanguage: { de: 0.9 } });
    const speak = (locale: string) =>
      service.speedOf({ entryId: LOCAL_ID, locale });
    expect(await speak("de-DE")).toBe(0.9);
    expect(await speak("en-US")).toBeUndefined();
    expect((await statusOfEntry(service, LOCAL_ID)).speedByLanguage).toEqual({
      de: 0.9,
    });
    await service.setSpeed({ entryId: LOCAL_ID, speed: 1.1 });
    expect(await speak("de-DE")).toBe(1.1);
    expect(await speak("en-US")).toBe(1.1);
    expect((await statusOfEntry(service, LOCAL_ID)).speedByLanguage).toEqual(
      {},
    );
  });

  it("uses the recommended speed of the entry for an engine without listed voices", async () => {
    const { service } = setup({ entryDefaultSpeed: 0.9 });
    expect(await service.speedOf({ entryId: LOCAL_ID })).toBe(0.9);
    expect((await statusOfEntry(service, LOCAL_ID)).speed).toBe(0.9);
    // A voice without one of its own takes the entry's.
    expect(
      (await statusOfEntry(service, KOKORO_ENTRY_ID)).voices[0]!.speed,
    ).toBe(1);
  });
});

describe("switching a speech recognition model", () => {
  async function installedOnDisk({
    variantId,
  }: {
    variantId: string;
  }): Promise<string> {
    const voiceDir = await mkdtemp(path.join(tmpdir(), "library-switch-"));
    const dir = path.join(voiceDir, "engines", MODEL_ID);
    await Bun.write(
      path.join(dir, ".installed.json"),
      JSON.stringify({
        stamp: stampOf({
          pins: pinsOf({ entry: MODEL_ENTRY, variantId }),
          platform: "linux-arm64",
        }),
      }),
    );
    return voiceDir;
  }

  it("keeps the old model until the new one is on this server", async () => {
    const voiceDir = await installedOnDisk({ variantId: "model-tiny" });
    const { service } = setup({ voiceDir });
    await service.install({
      entryId: MODEL_ID,
      userId: "admin",
      variantId: "model-base",
    });
    expect(await service.localFiles({ entryId: MODEL_ID })).toEqual({
      "model-tiny": path.join(voiceDir, "engines", MODEL_ID, "tiny.bin"),
    });
    await rm(voiceDir, { recursive: true, force: true });
  });

  it("offers nothing when no known model is on this server", async () => {
    const { service } = setup();
    await service.install({
      entryId: MODEL_ID,
      userId: "admin",
      variantId: "model-base",
    });
    expect(await service.localFiles({ entryId: MODEL_ID })).toBeUndefined();
  });
});
