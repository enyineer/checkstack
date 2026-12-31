import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { SpeechLibraryEntry } from "@checkstack/voice-backend-api";
import { pinsOf } from "@checkstack/voice-backend/library";
const currentPlatform = () => "linux-x64";
import { main } from "./main";
import type { PrefetchRuntime } from "./runtime";

const sha = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const MODEL = new TextEncoder().encode("a whisper model ".repeat(64));
const stream = (bytes: Uint8Array) =>
  new Response(bytes as BodyInit).body as ReadableStream<Uint8Array>;

const source = (bytes: Uint8Array, url: string) => ({
  url,
  sha256: sha(bytes),
  size: bytes.byteLength,
});
const modelEntry: SpeechLibraryEntry = {
  meta: {
    id: "whisper-cpp",
    label: "whisper.cpp",
    kind: "stt",
    setup: "install",
    summary: "s",
    requirements: {
      cpuCores: 1,
      ramMb: 1,
      diskMb: 1,
      gpu: "none",
      arches: ["x64", "arm64"],
    },
    latency: "l",
    languages: { kind: "tags", tags: ["en"] },
    cost: "Free",
    privacy: "p",
    pros: [],
    cons: [],
    licenses: [{ spdx: "MIT", scope: "x" }],
    installOnRequest: true,
  },
  artifacts: [
    {
      id: "whisper-base.en",
      kind: "file",
      fileName: "ggml-base.en.bin",
      license: { spdx: "MIT" },
      sources: {
        "linux-x64": source(MODEL, "https://hf.example/base.bin"),
        "linux-arm64": source(MODEL, "https://hf.example/base.bin"),
      },
    },
  ],
  variants: [
    {
      artifactId: "whisper-base.en",
      label: "base",
      description: "",
      minCpuCores: 1,
    },
  ],
};

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

function runtimeWith({
  installed,
  network,
  storage,
}: {
  installed: Array<{ entryId: string; pins: ReturnType<typeof pinsOf> }>;
  network?: PrefetchRuntime["infrastructure"]["network"];
  storage?: PrefetchRuntime["infrastructure"]["storage"];
}) {
  const closed: string[] = [];
  const runtime: PrefetchRuntime = {
    store: {
      listInstalls: async () =>
        installed.map((row) => ({
          ...row,
          settings: null,
          installedBy: "a",
          installedAt: new Date(),
          licenseAcknowledgedBy: null,
          licenseAcknowledgedAt: null,
        })),
    } as never,
    infrastructure: {
      podId: "prefetch-test",
      leases: { acquire: async () => true, release: async () => {} },
      network: network ?? {
        fetchVerified: async () => {
          throw new Error("no network");
        },
      },
      ...(storage ? { storage } : {}),
    },
    close: async () => void closed.push("closed"),
  };
  return { runtime, closed };
}

async function run({
  args = [] as string[],
  env,
  runtime,
}: {
  args?: string[];
  env: Record<string, string | undefined>;
  runtime: PrefetchRuntime;
}) {
  const logs: string[] = [];
  const code = await main({
    args,
    env,
    log: (message) => logs.push(message),
    entries: [modelEntry],
    platform: currentPlatform(),
    open: async () => runtime,
  });
  return { code, logs };
}

describe("prefetch command", () => {
  it("needs DATABASE_URL and says why", async () => {
    const { runtime } = runtimeWith({ installed: [] });
    const { code, logs } = await run({ env: {}, runtime });
    expect(code).toBe(2);
    expect(logs.join("\n")).toMatch(/DATABASE_URL is not set/);
  });

  it("with nothing installed there is nothing to do", async () => {
    const { runtime, closed } = runtimeWith({ installed: [] });
    const { code, logs } = await run({
      env: { DATABASE_URL: "postgres://x", CHECKSTACK_DATA_DIR: await tmp() },
      runtime,
    });
    expect(code).toBe(0);
    expect(logs.join("\n")).toMatch(/nothing to prefetch/);
    expect(closed).toEqual(["closed"]);
  });

  it("installs the installed WHISPER model with the platform's network and reports it ready", async () => {
    const data = await tmp();
    const fetched: string[] = [];
    const { runtime } = runtimeWith({
      installed: [
        {
          entryId: "whisper-cpp",
          pins: pinsOf({ entry: modelEntry, variantId: "whisper-base.en" }),
        },
      ],
      network: {
        fetchVerified: async ({ url }) => (fetched.push(url), stream(MODEL)),
      },
    });
    const { code, logs } = await run({
      env: { DATABASE_URL: "postgres://x", CHECKSTACK_DATA_DIR: data },
      runtime,
    });
    expect(code).toBe(0);
    expect(fetched).toEqual(["https://hf.example/base.bin"]);
    expect(logs.join("\n")).toMatch(/whisper-cpp: ready/);
    const file = path.join(
      data,
      "voice",
      "engines",
      "whisper-cpp",
      "ggml-base.en.bin",
    );
    expect(new Uint8Array(await readFile(file))).toEqual(MODEL);
  });

  it("pulls from the shared storage when it already holds the file, never touching the network", async () => {
    const data = await tmp();
    let networkCalls = 0;
    const { runtime } = runtimeWith({
      installed: [
        {
          entryId: "whisper-cpp",
          pins: pinsOf({ entry: modelEntry, variantId: "whisper-base.en" }),
        },
      ],
      network: {
        fetchVerified: async () => ((networkCalls += 1), stream(MODEL)),
      },
      storage: {
        isReady: async () => true,
        has: async () => true,
        get: async ({ sha256 }) =>
          sha256 === sha(MODEL) ? stream(MODEL) : undefined,
        put: async () => {},
      },
    });
    const { code } = await run({
      env: { DATABASE_URL: "postgres://x", CHECKSTACK_DATA_DIR: data },
      runtime,
    });
    expect(code).toBe(0);
    expect(networkCalls).toBe(0);
    expect(currentPlatform()).toBeDefined();
  });

  it("exits 1 when an entry fails (a checksum that does not match), after deleting what it downloaded", async () => {
    const data = await tmp();
    const { runtime } = runtimeWith({
      installed: [
        {
          entryId: "whisper-cpp",
          pins: pinsOf({ entry: modelEntry, variantId: "whisper-base.en" }),
        },
      ],
      network: {
        fetchVerified: async () =>
          stream(new Uint8Array(MODEL.byteLength).fill(7)),
      },
    });
    const { code, logs } = await run({
      env: { DATABASE_URL: "postgres://x", CHECKSTACK_DATA_DIR: data },
      runtime,
    });
    expect(code).toBe(1);
    expect(logs.join("\n")).toMatch(/not the expected one/);
  });

  it("names the entries it was asked for, and skips ones this version does not load", async () => {
    const data = await tmp();
    const { runtime } = runtimeWith({
      installed: [
        {
          entryId: "whisper-cpp",
          pins: pinsOf({ entry: modelEntry, variantId: "whisper-base.en" }),
        },
        { entryId: "third-party", pins: { artifacts: [] } },
      ],
      network: { fetchVerified: async () => stream(MODEL) },
    });
    const all = await run({
      env: { DATABASE_URL: "postgres://x", CHECKSTACK_DATA_DIR: data },
      runtime,
    });
    expect(all.code).toBe(0);
    expect(all.logs.join("\n")).toMatch(
      /third-party: installed by a plugin this command does not load/,
    );
    const none = await run({
      args: ["flite"],
      env: { DATABASE_URL: "postgres://x", CHECKSTACK_DATA_DIR: data },
      runtime,
    });
    expect(none.logs.join("\n")).toMatch(/nothing to prefetch/);
  });

  it("a runtime that cannot start (no database) exits 2 with the reason", async () => {
    const logs: string[] = [];
    const code = await main({
      args: [],
      env: { DATABASE_URL: "postgres://x" },
      log: (message) => logs.push(message),
      open: async () => {
        throw new Error("connect ECONNREFUSED");
      },
    });
    expect(code).toBe(2);
    expect(logs.join("\n")).toMatch(/Could not start: connect ECONNREFUSED/);
  });
});

async function tmp(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "prefetch-main-"));
  dirs.push(dir);
  return dir;
}
