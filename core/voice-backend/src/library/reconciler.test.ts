import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import type { SpeechInstallPins } from "../schema";
import {
  entryDirOf,
  reconcileSpeechEngines,
  ABANDONED_MS,
  type DesiredEntry,
  type PodEntryState,
  type ReconcilerDeps,
  type ReconcilerLeases,
  type ReconcilerStorage,
} from "./reconciler";

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const toStream = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

function tarOf({ name, data }: { name: string; data: string }): Uint8Array {
  const enc = new TextEncoder();
  const header = new Uint8Array(512);
  const put = (text: string, at: number) => header.set(enc.encode(text), at);
  put(name, 0);
  put("0000755\0", 100);
  put(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
  put("0", 156);
  put("        ", 148);
  let sum = 0;
  for (const byte of header) sum += byte;
  put(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  const body = new Uint8Array(512);
  body.set(enc.encode(data));
  const end = new Uint8Array(1024);
  return new Uint8Array([...header, ...body, ...end]);
}

const ARCHIVE = new Uint8Array(
  gzipSync(tarOf({ name: "usr/bin/say", data: "engine-bytes" })),
);
const MODEL = new TextEncoder().encode("model-bytes".repeat(20));

function pinsFor({
  archive = ARCHIVE,
  model,
}: { archive?: Uint8Array; model?: boolean } = {}): SpeechInstallPins {
  const artifacts: SpeechInstallPins["artifacts"] = [
    {
      id: "engine",
      kind: "tar.gz",
      sources: {
        "linux-x64": {
          url: "https://up.example/engine.tar.gz",
          sha256: sha(archive),
          size: archive.byteLength,
        },
        "linux-arm64": {
          url: "https://up.example/engine.tar.gz",
          sha256: sha(archive),
          size: archive.byteLength,
        },
      },
    },
  ];
  if (model) {
    const source = {
      url: "https://up.example/m.bin",
      sha256: sha(MODEL),
      size: MODEL.byteLength,
    };
    artifacts.push({
      id: "model",
      kind: "file",
      fileName: "m.bin",
      sources: { "linux-x64": source, "linux-arm64": source },
    });
  }
  return { artifacts };
}

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

function memoryStorage(): ReconcilerStorage & {
  objects: Map<string, Uint8Array>;
  puts: number;
} {
  const objects = new Map<string, Uint8Array>();
  return {
    objects,
    puts: 0,
    isReady: async () => true,
    has: async ({ sha256 }) => objects.has(sha256),
    get: async ({ sha256 }) => {
      const bytes = objects.get(sha256);
      return bytes ? toStream(bytes) : undefined;
    },
    async put({ sha256, body }) {
      this.puts += 1;
      objects.set(
        sha256,
        new Uint8Array(await new Response(body).arrayBuffer()),
      );
    },
  };
}

function memoryLeases(): ReconcilerLeases & { held: Map<string, string> } {
  const held = new Map<string, string>();
  return {
    held,
    acquire: async ({ sha256, holder }) => {
      const current = held.get(sha256);
      if (current !== undefined && current !== holder) return false;
      held.set(sha256, holder);
      return true;
    },
    release: async ({ sha256, holder }) => {
      if (held.get(sha256) === holder) held.delete(sha256);
    },
  };
}

async function pod({
  podId,
  upstream,
  storage,
  leases = memoryLeases(),
  voiceDir,
}: {
  podId: string;
  upstream: Map<string, Uint8Array>;
  storage?: ReconcilerStorage;
  leases?: ReconcilerLeases;
  voiceDir?: string;
}) {
  const dir =
    voiceDir ?? (await mkdtemp(path.join(tmpdir(), `voice-${podId}-`)));
  dirs.push(dir);
  const reports: Array<{ entryId: string; status: PodEntryState }> = [];
  const forgotten: string[] = [];
  const fetches: string[] = [];
  const deps: ReconcilerDeps = {
    voiceDir: dir,
    podId,
    platform: "linux-x64",
    storage,
    leases,
    peerPollMs: 1,
    waitForPeerMs: 50,
    network: {
      async fetchVerified({ url }) {
        fetches.push(url);
        const bytes = upstream.get(url);
        if (!bytes) throw new Error("404");
        return toStream(bytes);
      },
    },
    report: async (args) => void reports.push(args),
    forgetEntry: async ({ entryId }) => void forgotten.push(entryId),
  };
  return { deps, dir, reports, forgotten, fetches };
}

const upstreamOf = (...pairs: Array<[string, Uint8Array]>) =>
  new Map<string, Uint8Array>(pairs);
const lastState = (
  reports: Array<{ entryId: string; status: PodEntryState }>,
) => reports.at(-1)?.status.state;

describe("reconcileSpeechEngines", () => {
  it("an empty data dir installs the pinned engine and model, then reports ready", async () => {
    const upstream = upstreamOf(
      ["https://up.example/engine.tar.gz", ARCHIVE],
      ["https://up.example/m.bin", MODEL],
    );
    const p = await pod({ podId: "a", upstream });
    const desired: DesiredEntry[] = [
      { entryId: "tts", pins: pinsFor({ model: true }) },
    ];
    const result = await reconcileSpeechEngines({ deps: p.deps, desired });
    expect(result.ready).toEqual(["tts"]);
    expect(
      await readFile(
        path.join(
          entryDirOf({ voiceDir: p.dir, entryId: "tts" }),
          "usr/bin/say",
        ),
        "utf8",
      ),
    ).toBe("engine-bytes");
    expect(
      await readFile(
        path.join(entryDirOf({ voiceDir: p.dir, entryId: "tts" }), "m.bin"),
      ),
    ).toEqual(Buffer.from(MODEL));
    expect(lastState(p.reports)).toBe("ready");
    expect(p.fetches).toHaveLength(2);
    // A second pass downloads nothing.
    await reconcileSpeechEngines({ deps: p.deps, desired });
    expect(p.fetches).toHaveLength(2);
  });

  it("a checksum mismatch fails, reports the reason, and leaves no partial or installed files", async () => {
    const tampered = new Uint8Array(ARCHIVE.byteLength);
    tampered.set(ARCHIVE);
    tampered[20] = (tampered[20] ?? 0) ^ 0xff;
    const upstream = upstreamOf(["https://up.example/engine.tar.gz", tampered]);
    const p = await pod({ podId: "a", upstream });
    const result = await reconcileSpeechEngines({
      deps: p.deps,
      desired: [{ entryId: "tts", pins: pinsFor() }],
    });
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0]?.reason).toContain("not the expected one");
    const last = p.reports.at(-1)?.status;
    expect(last).toMatchObject({ state: "failed" });
    expect(
      await stat(entryDirOf({ voiceDir: p.dir, entryId: "tts" })).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
    expect(await readdir(path.join(p.dir, "downloads"))).toEqual([]);
  });

  it("a full data volume fails the entry and says how much space it needs", async () => {
    // Only Linux has the device that stands in for a full disk.
    if (!existsSync("/dev/full")) return;
    const p = await pod({
      podId: "a",
      upstream: upstreamOf(["https://up.example/m.bin", MODEL]),
    });
    // Every write to /dev/full fails the way a write to a full disk does.
    const downloads = path.join(p.dir, "downloads");
    await mkdir(downloads, { recursive: true });
    await symlink("/dev/full", path.join(downloads, `${sha(MODEL)}.bin.a.partial`));
    const [, model] = pinsFor({ model: true }).artifacts;
    await reconcileSpeechEngines({
      deps: p.deps,
      desired: [{ entryId: "stt", pins: { artifacts: [model!] } }],
    });
    expect(p.reports.at(-1)?.status).toMatchObject({
      state: "failed",
      reason: expect.stringMatching(
        /^Not enough disk space on the data volume: this needs .+ Free some space/,
      ),
    });
  });

  it("on a shared volume, leaves another pod's work alone until it is abandoned", async () => {
    const upstream = upstreamOf(["https://up.example/engine.tar.gz", ARCHIVE]);
    const p = await pod({ podId: "a", upstream });
    const engines = path.join(p.dir, "engines");
    const busy = path.join(engines, ".staging-tts-b-1");
    const abandoned = path.join(engines, ".staging-tts-c-1");
    const partial = path.join(p.dir, "downloads", `${sha(MODEL)}.bin.b.partial`);
    await mkdir(busy, { recursive: true });
    await mkdir(abandoned, { recursive: true });
    await mkdir(path.dirname(partial), { recursive: true });
    await writeFile(partial, "half");
    const old = new Date(Date.now() - ABANDONED_MS - 1000);
    await utimes(abandoned, old, old);
    const result = await reconcileSpeechEngines({
      deps: p.deps,
      desired: [{ entryId: "tts", pins: pinsFor() }],
    });
    expect(result.ready).toEqual(["tts"]);
    expect(result.removed).toEqual([]);
    expect((await readdir(engines)).toSorted()).toEqual([
      ".staging-tts-b-1",
      "tts",
    ]);
    expect(await readFile(partial, "utf8")).toBe("half");
  });

  it("two pods sharing one volume both end up with the engine", async () => {
    const upstream = upstreamOf(["https://up.example/engine.tar.gz", ARCHIVE]);
    const a = await pod({ podId: "a", upstream });
    const b = await pod({ podId: "b", upstream });
    const desired = [{ entryId: "tts", pins: pinsFor() }];
    const results = await Promise.all([
      reconcileSpeechEngines({ deps: a.deps, desired }),
      reconcileSpeechEngines({
        deps: { ...b.deps, voiceDir: a.dir },
        desired,
      }),
    ]);
    expect(results.map((result) => result.failed)).toEqual([[], []]);
    expect(await readdir(path.join(a.dir, "engines"))).toEqual(["tts"]);
  });

  it("an upstream outage fails with the reason and a later pass recovers", async () => {
    const upstream = upstreamOf();
    const p = await pod({ podId: "a", upstream });
    const desired = [{ entryId: "tts", pins: pinsFor() }];
    expect(
      (await reconcileSpeechEngines({ deps: p.deps, desired })).failed,
    ).toHaveLength(1);
    upstream.set("https://up.example/engine.tar.gz", ARCHIVE);
    expect(
      (await reconcileSpeechEngines({ deps: p.deps, desired })).ready,
    ).toEqual(["tts"]);
  });

  it("with storage, the first pod downloads upstream once and the second pulls from storage", async () => {
    const upstream = upstreamOf(["https://up.example/engine.tar.gz", ARCHIVE]);
    const storage = memoryStorage();
    const leases = memoryLeases();
    const first = await pod({ podId: "a", upstream, storage, leases });
    const second = await pod({ podId: "b", upstream, storage, leases });
    const desired = [{ entryId: "tts", pins: pinsFor() }];
    await reconcileSpeechEngines({ deps: first.deps, desired });
    await reconcileSpeechEngines({ deps: second.deps, desired });
    expect(first.fetches).toHaveLength(1);
    expect(second.fetches).toHaveLength(0);
    expect(storage.puts).toBe(1);
    expect(lastState(second.reports)).toBe("ready");
    expect(
      await readFile(
        path.join(
          entryDirOf({ voiceDir: second.dir, entryId: "tts" }),
          "usr/bin/say",
        ),
        "utf8",
      ),
    ).toBe("engine-bytes");
  });

  it("the lease keeps a second pod from downloading upstream while the first holds it", async () => {
    const upstream = upstreamOf(["https://up.example/engine.tar.gz", ARCHIVE]);
    const storage = memoryStorage();
    const leases = memoryLeases();
    leases.held.set(sha(ARCHIVE), "other-pod");
    const waiting = await pod({ podId: "b", upstream, storage, leases });
    const result = await reconcileSpeechEngines({
      deps: waiting.deps,
      desired: [{ entryId: "tts", pins: pinsFor() }],
    });
    expect(waiting.fetches).toHaveLength(0);
    expect(result.failed[0]?.reason).toContain("waiting for another server");
    // The holder finishes: the bytes appear in storage and this pod picks them up.
    storage.objects.set(sha(ARCHIVE), ARCHIVE);
    leases.held.clear();
    const retry = await reconcileSpeechEngines({
      deps: waiting.deps,
      desired: [{ entryId: "tts", pins: pinsFor() }],
    });
    expect(retry.ready).toEqual(["tts"]);
    expect(waiting.fetches).toHaveLength(0);
  });

  it("two pods racing: exactly one downloads upstream", async () => {
    const upstream = upstreamOf(["https://up.example/engine.tar.gz", ARCHIVE]);
    const storage = memoryStorage();
    const leases = memoryLeases();
    const a = await pod({ podId: "a", upstream, storage, leases });
    const b = await pod({ podId: "b", upstream, storage, leases });
    const desired = [{ entryId: "tts", pins: pinsFor() }];
    await Promise.all([
      reconcileSpeechEngines({ deps: a.deps, desired }),
      reconcileSpeechEngines({ deps: b.deps, desired }),
    ]);
    expect(a.fetches.length + b.fetches.length).toBe(1);
    expect(lastState(a.reports)).toBe("ready");
    expect(lastState(b.reports)).toBe("ready");
  });

  it("a corrupt object in storage fails the pod instead of installing it", async () => {
    const storage = memoryStorage();
    storage.objects.set(sha(ARCHIVE), new Uint8Array(ARCHIVE.byteLength));
    const p = await pod({ podId: "a", upstream: upstreamOf(), storage });
    const result = await reconcileSpeechEngines({
      deps: p.deps,
      desired: [{ entryId: "tts", pins: pinsFor() }],
    });
    expect(result.failed[0]?.reason).toContain("not the expected one");
  });

  it("uninstall: an entry that is no longer desired is deleted from the volume and forgotten", async () => {
    const upstream = upstreamOf(["https://up.example/engine.tar.gz", ARCHIVE]);
    const p = await pod({ podId: "a", upstream });
    await reconcileSpeechEngines({
      deps: p.deps,
      desired: [{ entryId: "tts", pins: pinsFor() }],
    });
    const result = await reconcileSpeechEngines({ deps: p.deps, desired: [] });
    expect(result.removed).toEqual(["tts"]);
    expect(p.forgotten).toEqual(["tts"]);
    expect(
      await stat(entryDirOf({ voiceDir: p.dir, entryId: "tts" })).then(
        () => true,
        () => false,
      ),
    ).toBe(false);
  });

  it("a changed pin (a newer pinned version) reinstalls", async () => {
    const v2 = new Uint8Array(
      gzipSync(tarOf({ name: "usr/bin/say", data: "engine-v2" })),
    );
    const upstream = upstreamOf(["https://up.example/engine.tar.gz", ARCHIVE]);
    const p = await pod({ podId: "a", upstream });
    await reconcileSpeechEngines({
      deps: p.deps,
      desired: [{ entryId: "tts", pins: pinsFor() }],
    });
    upstream.set("https://up.example/engine.tar.gz", v2);
    await reconcileSpeechEngines({
      deps: p.deps,
      desired: [{ entryId: "tts", pins: pinsFor({ archive: v2 }) }],
    });
    expect(
      await readFile(
        path.join(
          entryDirOf({ voiceDir: p.dir, entryId: "tts" }),
          "usr/bin/say",
        ),
        "utf8",
      ),
    ).toBe("engine-v2");
  });

  it("a platform without a pinned source reports it", async () => {
    const p = await pod({ podId: "a", upstream: upstreamOf() });
    const pins: SpeechInstallPins = {
      artifacts: [
        {
          id: "x",
          kind: "file",
          sources: {
            "linux-arm64": {
              url: "https://x.example/a",
              sha256: "a".repeat(64),
              size: 1,
            },
          },
        },
      ],
    };
    const result = await reconcileSpeechEngines({
      deps: p.deps,
      desired: [{ entryId: "tts", pins }],
    });
    expect(result.failed[0]?.reason).toContain("not available for linux-x64");
  });
});
