/**
 * Smoke test with REAL internet downloads: can the outbound network + storage
 * platform fetch a real text-to-speech engine package (Alpine `espeak-ng`) and
 * a real speech-to-text model (whisper.cpp `ggml-tiny.en.bin`, ~78 MB)
 *
 * - through a corporate-style MIRROR with Basic credentials (no direct
 *   fallback), and through a real HTTP PROXY (squid), to the real internet;
 * - into S3 (MinIO) and into a local folder, STREAMED with bounded memory;
 * - and that a SEPARATE Bun process (a second Checkstack container) finds the
 *   stored files through the shared settings and re-hashes them.
 *
 * Opt-in on purpose: it downloads ~87 MB per path and needs the IT services.
 * `bun run it:up` first, then
 *
 *   CHECKSTACK_IT=1 CHECKSTACK_E2E_NETWORK=1 \
 *   CHECKSTACK_IT_PG_URL=postgres://ituser:it-postgres-pass@127.0.0.1:25432/checkstack_it \
 *   bun test scripts/speech-artifacts-smoke.it.test.ts
 *
 * (`bun run test` never runs it: `*.it.test.ts` is excluded from the unit lane.)
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { DownloadError } from "../core/outbound-proxy-backend-api/src";
import { createNetworkService } from "../core/outbound-proxy-backend/src/network-service";
import {
  createConfigStore,
  mirrorRule,
} from "../core/outbound-proxy-backend/src/test-support";
import type { StorageService } from "../core/storage-backend-api/src";
import * as storageSchema from "../core/storage-backend/src/schema";
import {
  isIntegrationEnabled,
  itServices,
  withTestDb,
  type TestDb,
} from "../core/test-utils-backend/src";
import {
  watchLiveMemory,
  type LiveMemoryResult,
} from "./__fixtures__/live-memory";
import {
  SPEECH_ARTIFACTS,
  type SpeechArtifact,
} from "./__fixtures__/speech-artifacts";
import {
  buildSpeechStorage,
  type StorageTarget,
} from "./__fixtures__/speech-storage-harness";
import { LOCAL_ADAPTER_ID } from "../plugins/storage-local-backend/src/plugin-metadata";
import { S3_ADAPTER_ID } from "../plugins/storage-s3-backend/src/plugin-metadata";

const ROOT = path.resolve(import.meta.dir, "..");
const enabled =
  isIntegrationEnabled() && Boolean(process.env.CHECKSTACK_E2E_NETWORK);
const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://ituser:it-postgres-pass@127.0.0.1:25432/checkstack_it";
const PROXY_CONTAINER =
  process.env.CHECKSTACK_IT_PROXY_CONTAINER ?? "checkstack-it-proxy-1";

const MIRROR_USER = "svc-mirror";
const MIRROR_PASSWORD = "mirror-pw";
const MIRROR_AUTH = `Basic ${Buffer.from(`${MIRROR_USER}:${MIRROR_PASSWORD}`).toString("base64")}`;

/**
 * Live-memory growth allowed (see `live-memory.ts`: a GC runs before every
 * sample, so lazily freed garbage does not count). The big artifact is 78 MB:
 * a buffering path would keep all of it reachable and blow past every bound.
 */
const MAX_LIVE_GROWTH_BYTES = 32 * 1024 * 1024;
/**
 * Resident-memory growth allowed while the SECOND process reads a 78 MB object.
 * The live-bytes number above cannot see a response body held in native memory
 * (measured: an S3 `get` that buffers the whole object grows live bytes by only
 * 0.25 MB but resident memory by 73-80 MB), so the read is bounded on both. A
 * streaming read stays at 3-17 MB resident (300 runs on macOS, 75 on Linux
 * arm64/x64); buffering the object is 73+ MB.
 */
const MAX_READ_RSS_GROWTH_BYTES = 40 * 1024 * 1024;
/**
 * The S3 adapter uploads in 16 MiB parts and the runtime keeps a few of them
 * alive while their requests settle (measured: 65-100 MB live), so a 78 MB
 * upload cannot be told from buffering by this number alone. The synthetic
 * stream test below can: it pushes 512 MB through S3 and must stay far below it.
 */
const MAX_S3_LIVE_GROWTH_BYTES = 128 * 1024 * 1024;
const SYNTHETIC_BYTES = 512 * 1024 * 1024;
const MAX_SYNTHETIC_LIVE_GROWTH_BYTES = 160 * 1024 * 1024;

const describeMemory = (memory: LiveMemoryResult) => ({
  peakLiveGrowth: MB(memory.peakLiveGrowthBytes),
  peakRssGrowth: MB(memory.peakRssGrowthBytes),
});
const MB = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const ReaderOutputSchema = z.object({
  pid: z.number(),
  peakLiveGrowthBytes: z.number(),
  peakRssGrowthBytes: z.number(),
  results: z.array(
    z.object({
      sha256: z.string(),
      actualSha256: z.string(),
      size: z.number(),
      adapterId: z.string(),
    }),
  ),
});

interface MirrorRequest {
  path: string;
  authorization: string | null;
}

/** A corporate-style mirror: `/hf/...` and `/alpine/...` stream from the real upstream. */
function startMirror() {
  const seen: MirrorRequest[] = [];
  let bytesServed = 0;
  const upstreamOf = (pathname: string): string | undefined => {
    if (pathname.startsWith("/hf/"))
      return `https://huggingface.co/${pathname.slice("/hf/".length)}`;
    if (pathname.startsWith("/alpine/"))
      return `https://dl-cdn.alpinelinux.org/alpine/${pathname.slice("/alpine/".length)}`;
    return undefined;
  };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const authorization = request.headers.get("authorization");
      seen.push({ path: pathname, authorization });
      if (authorization !== MIRROR_AUTH)
        return new Response("unauthorized", { status: 401 });
      const upstream = upstreamOf(pathname);
      if (!upstream) return new Response("not found", { status: 404 });
      // Bun follows the CDN redirect (Hugging Face answers 302) and streams.
      const response = await fetch(upstream);
      const counted = response.body?.pipeThrough(
        new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            bytesServed += chunk.byteLength;
            controller.enqueue(chunk);
          },
        }),
      );
      return new Response(counted, {
        status: response.status,
        headers: {
          "content-length": response.headers.get("content-length") ?? "",
        },
      });
    },
  });
  return {
    server,
    seen,
    origin: `http://127.0.0.1:${server.port}`,
    bytesServed: () => bytesServed,
    stop: () => server.stop(true),
  };
}

async function squidLines(): Promise<string[]> {
  const proc = Bun.spawn(
    ["docker", "exec", PROXY_CONTAINER, "cat", "/var/log/squid/access.log"],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const text = await new Response(proc.stdout).text();
  await proc.exited;
  return text.split("\n").filter((line) => line.length > 0);
}

/**
 * Squid logs a CONNECT tunnel only when it CLOSES (the client keeps it alive
 * after a download), so the access log cannot show routing during the run.
 * Instead, poll squid's own `active_requests` report from inside the container
 * and collect every upstream target it sees a client request.
 */
function watchSquidTargets() {
  const targets = new Set<string>();
  let running = true;
  const loop = (async () => {
    while (running) {
      const proc = Bun.spawn(
        [
          "docker",
          "exec",
          PROXY_CONTAINER,
          "bash",
          "-c",
          'exec 3<>/dev/tcp/127.0.0.1/3128; printf "GET /squid-internal-mgr/active_requests HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n" >&3; timeout 3 cat <&3',
        ],
        { stdout: "pipe", stderr: "ignore" },
      );
      const text = await new Response(proc.stdout).text();
      await proc.exited;
      for (const match of text.matchAll(/^uri (\S+)$/gm)) {
        const uri = match[1] ?? "";
        if (!uri.includes("squid-internal-mgr")) targets.add(uri);
      }
    }
  })();
  return {
    async stop(): Promise<string[]> {
      running = false;
      await loop;
      return [...targets].toSorted();
    },
  };
}

describe.skipIf(!enabled)(
  "speech artifacts: real downloads into S3 and a local folder",
  () => {
    let platformDb: TestDb<typeof storageSchema>;
    let folder: string;
    let s3Target: StorageTarget;
    let localTarget: StorageTarget;
    let s3: StorageService;
    let local: StorageService;
    const stored: Array<{
      storage: StorageService;
      namespace: string;
      sha256: string;
    }> = [];
    const report: Record<string, unknown> = {};

    function service({
      store,
    }: {
      store: ReturnType<typeof createConfigStore>;
    }) {
      return createNetworkService({
        loadConfig: store.load,
        secrets: {
          resolveSecret: async ({ name }) => {
            if (name === "mirror-credentials")
              return `${MIRROR_USER}:${MIRROR_PASSWORD}`;
            throw new Error(`unknown secret ${name}`);
          },
        },
        listArtifacts: () => [],
        userAgent: () => "checkstack-speech-smoke",
        sleep: async () => {},
      });
    }

    /** Download one artifact through `network` and stream it straight into `storage`. */
    async function downloadInto({
      network,
      artifact,
      storage,
      namespace,
    }: {
      network: ReturnType<typeof service>;
      artifact: SpeechArtifact;
      storage: StorageService;
      namespace: string;
    }) {
      let received = 0;
      const watch = watchLiveMemory();
      try {
        const body = await network.fetchVerified({
          url: artifact.url,
          sha256: artifact.sha256,
          size: artifact.size,
          onProgress: ({ receivedBytes }) => {
            received = receivedBytes;
          },
        });
        const object = await storage.put({
          namespace,
          sha256: artifact.sha256,
          size: artifact.size,
          body,
        });
        stored.push({ storage, namespace, sha256: artifact.sha256 });
        return { object, received, memory: watch.stop() };
      } catch (error) {
        watch.stop();
        throw error;
      }
    }

    beforeAll(async () => {
      platformDb = await withTestDb({
        schema: storageSchema,
        migrationsFolder: path.join(ROOT, "core/storage-backend/drizzle"),
      });
      folder = await mkdtemp(path.join(tmpdir(), "checkstack-speech-smoke-"));
      s3Target = {
        adapterId: S3_ADAPTER_ID,
        namespace: "voice-speech-smoke-s3",
        input: {
          endpoint: itServices.minio.url,
          region: itServices.minio.region,
          bucket: itServices.minio.bucket,
          prefix: `speech-smoke-${crypto.randomUUID().slice(0, 8)}`,
          forcePathStyle: true,
          accessKeyId: itServices.minio.accessKeyId,
          secretAccessKey: itServices.minio.secretAccessKey,
        },
      };
      localTarget = {
        adapterId: LOCAL_ADAPTER_ID,
        namespace: "voice-speech-smoke-local",
        input: { directory: folder },
      };
      s3 = await buildSpeechStorage({ db: platformDb.db, target: s3Target });
      local = await buildSpeechStorage({
        db: platformDb.db,
        target: localTarget,
      });
    });

    afterAll(async () => {
      for (const { storage, namespace, sha256 } of stored) {
        await storage.delete({ namespace, sha256 }).catch(() => undefined);
      }
      await platformDb?.dispose();
      if (folder) await rm(folder, { recursive: true, force: true });
      console.log(`speech smoke report: ${JSON.stringify(report, null, 2)}`);
    });

    it("the pinned artifacts are the two real, different kinds", () => {
      expect(SPEECH_ARTIFACTS.map((a) => a.purpose).toSorted()).toEqual([
        "speech-to-text model",
        "text-to-speech engine",
      ]);
    });

    it("mirror path: downloads both artifacts through a credentialed mirror (no direct fallback) into S3", async () => {
      const mirror = startMirror();
      try {
        const store = createConfigStore({
          allowDirectFallback: false,
          rules: [
            mirrorRule({
              id: "hf",
              name: "Hugging Face mirror",
              match: "https://huggingface.co/",
              replaceWith: `${mirror.origin}/hf/`,
              credentialsSecretName: "mirror-credentials",
            }),
            mirrorRule({
              id: "alpine",
              name: "Alpine mirror",
              match: "https://dl-cdn.alpinelinux.org/alpine/",
              replaceWith: `${mirror.origin}/alpine/`,
              credentialsSecretName: "mirror-credentials",
            }),
          ],
        });
        const network = service({ store });
        const perArtifact: Record<string, unknown> = {};
        for (const artifact of SPEECH_ARTIFACTS) {
          const result = await downloadInto({
            network,
            artifact,
            storage: s3,
            namespace: s3Target.namespace,
          });
          expect(result.received).toBe(artifact.size);
          expect(result.object).toMatchObject({
            sha256: artifact.sha256,
            size: artifact.size,
            adapterId: S3_ADAPTER_ID,
          });
          expect(result.memory.peakLiveGrowthBytes).toBeLessThan(
            MAX_S3_LIVE_GROWTH_BYTES,
          );
          perArtifact[artifact.id] = {
            bytes: result.received,
            ...describeMemory(result.memory),
          };
        }
        // The mirror saw both requests, with the Basic credentials from the secret.
        expect(mirror.seen.map((r) => r.path).toSorted()).toEqual(
          SPEECH_ARTIFACTS.map((a) => new URL(a.url).pathname)
            .map((p) => (p.startsWith("/alpine/") ? p : `/hf${p}`))
            .toSorted(),
        );
        for (const request of mirror.seen)
          expect(request.authorization).toBe(MIRROR_AUTH);
        expect(mirror.bytesServed()).toBe(
          SPEECH_ARTIFACTS.reduce((sum, a) => sum + a.size, 0),
        );
        report.mirrorPath = {
          mirrorRequests: mirror.seen,
          mirrorBytesServed: mirror.bytesServed(),
          perArtifact,
        };
      } finally {
        await mirror.stop();
      }
    }, 600_000);

    it("mirror down: fails with a clear DownloadError and makes NO direct upstream request", async () => {
      const dead = startMirror();
      const origin = dead.origin;
      await dead.stop();
      // Squid is configured as the proxy (127.0.0.1 bypasses it), so a direct
      // fallback to the real upstream WOULD show up in its access log.
      const baseline = (await squidLines()).length;
      const squid = watchSquidTargets();
      const store = createConfigStore({
        proxyUrl: itServices.proxy.url,
        noProxy: "127.0.0.1",
        allowDirectFallback: false,
        rules: [
          mirrorRule({
            match: "https://huggingface.co/",
            replaceWith: `${origin}/hf/`,
            credentialsSecretName: "mirror-credentials",
          }),
          mirrorRule({
            id: "alpine",
            match: "https://dl-cdn.alpinelinux.org/alpine/",
            replaceWith: `${origin}/alpine/`,
            credentialsSecretName: "mirror-credentials",
          }),
        ],
      });
      const network = service({ store });
      for (const artifact of SPEECH_ARTIFACTS) {
        const error = await network
          .fetchVerified({
            url: artifact.url,
            sha256: artifact.sha256,
            size: artifact.size,
          })
          .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(DownloadError);
        const failure = error as DownloadError;
        expect(failure.mirrorUsed).toBe(true);
        expect(failure.effectiveUrl.startsWith(origin)).toBe(true);
        expect(failure.attempts.length).toBeGreaterThan(0);
        for (const attempt of failure.attempts)
          expect(attempt.url.startsWith(origin)).toBe(true);
        expect(failure.hint.length).toBeGreaterThan(0);
      }
      await Bun.sleep(1500);
      const targets = await squid.stop();
      const lines = (await squidLines()).slice(baseline);
      expect(
        targets.filter((t) => /huggingface|alpinelinux|hf\.co/.test(t)),
      ).toEqual([]);
      expect(
        lines.filter((l) => /huggingface|alpinelinux|hf\.co/.test(l)),
      ).toEqual([]);
      report.mirrorDown = {
        squidTargetsSeen: targets,
        newSquidLogLines: lines.length,
        directUpstreamRequests: 0,
      };
    }, 120_000);

    it("proxy path: downloads both artifacts through squid to the real internet into a local folder", async () => {
      const squid = watchSquidTargets();
      const network = service({
        store: createConfigStore({ proxyUrl: itServices.proxy.url }),
      });
      const perArtifact: Record<string, unknown> = {};
      for (const artifact of SPEECH_ARTIFACTS) {
        const result = await downloadInto({
          network,
          artifact,
          storage: local,
          namespace: localTarget.namespace,
        });
        expect(result.received).toBe(artifact.size);
        expect(result.object).toMatchObject({
          sha256: artifact.sha256,
          size: artifact.size,
          adapterId: LOCAL_ADAPTER_ID,
        });
        // No memory bound here: through a proxy tunnel Bun's fetch reads ahead to a
        // plateau of about 50-60 MB whatever the file size, which a 78 MB artifact
        // cannot tell apart from buffering it whole (CI saw 61 MB on one run and
        // under 32 MB on the next). The streaming proof for the proxied path is
        // the 512 MB test in core/outbound-proxy-backend/src/network-proxy.it.test.ts;
        // the number is still recorded in the report below.
        const onDisk = path.join(
          folder,
          localTarget.namespace,
          artifact.sha256.slice(0, 2),
          artifact.sha256.slice(2, 4),
          artifact.sha256,
        );
        expect((await stat(onDisk)).size).toBe(artifact.size);
        perArtifact[artifact.id] = {
          bytes: result.received,
          ...describeMemory(result.memory),
        };
      }
      const targets = await squid.stop();
      expect(targets).toContain("huggingface.co:443");
      expect(targets).toContain("dl-cdn.alpinelinux.org:443");
      // Hugging Face redirects the file to its CDN: that hop goes through the proxy too.
      expect(targets.some((t) => /hf\.co:443$/.test(t))).toBe(true);
      report.proxyPath = { squidSawTunnelsTo: targets, perArtifact };
    }, 600_000);

    it("memory stays bounded: a 1 GiB stream goes into S3 and a folder with a fraction of that in RAM", async () => {
      const chunk = new Uint8Array(64 * 1024).map((_, i) => (i * 13 + 5) % 251);
      const hash = createHash("sha256");
      for (let sent = 0; sent < SYNTHETIC_BYTES; sent += chunk.byteLength)
        hash.update(chunk);
      const sha256 = hash.digest("hex");
      const stream = () => {
        let sent = 0;
        return new ReadableStream<Uint8Array>({
          pull(controller) {
            if (sent >= SYNTHETIC_BYTES) return controller.close();
            controller.enqueue(chunk.slice());
            sent += chunk.byteLength;
          },
        });
      };
      const growth: Record<string, unknown> = {};
      for (const [label, storage, namespace] of [
        ["s3", s3, s3Target.namespace],
        ["local", local, localTarget.namespace],
      ] as const) {
        const watch = watchLiveMemory();
        await storage.put({
          namespace,
          sha256,
          size: SYNTHETIC_BYTES,
          body: stream(),
        });
        const memory = watch.stop();
        stored.push({ storage, namespace, sha256 });
        expect(memory.peakLiveGrowthBytes).toBeLessThan(
          MAX_SYNTHETIC_LIVE_GROWTH_BYTES,
        );
        growth[label] = describeMemory(memory);
        await storage.delete({ namespace, sha256 });
      }
      report.syntheticStream = { bytes: SYNTHETIC_BYTES, memory: growth };
    }, 300_000);

    it("checksum guard: a wrong pinned sha256 fails with checksum-mismatch and nothing is stored", async () => {
      const apk = SPEECH_ARTIFACTS.find((a) => a.id === "espeak-ng-apk")!;
      const wrong = createHash("sha256").update("not the engine").digest("hex");
      const network = service({
        store: createConfigStore({ proxyUrl: itServices.proxy.url }),
      });
      const namespace = s3Target.namespace;
      const error = await network
        .fetchVerified({ url: apk.url, sha256: wrong, size: apk.size })
        .then((body) =>
          s3.put({ namespace, sha256: wrong, size: apk.size, body }),
        )
        .catch((e: unknown) => e);
      const mismatch =
        error instanceof DownloadError
          ? error
          : (error as Error & { cause?: unknown }).cause;
      expect(mismatch).toBeInstanceOf(DownloadError);
      expect((mismatch as DownloadError).kind).toBe("checksum-mismatch");
      expect(await s3.head({ namespace, sha256: wrong })).toBeUndefined();
      expect(await s3.has({ namespace, sha256: wrong })).toBe(false);
    }, 120_000);

    it("a SECOND process finds both targets' files through the shared settings and re-hashes them", async () => {
      const outputs: Record<string, unknown> = {};
      for (const [label, target] of [
        ["s3", s3Target],
        ["local", localTarget],
      ] as const) {
        const proc = Bun.spawn(
          [
            "bun",
            "run",
            path.join(ROOT, "scripts/__fixtures__/speech-artifacts-reader.ts"),
          ],
          {
            cwd: ROOT,
            stdout: "pipe",
            stderr: "pipe",
            env: {
              ...process.env,
              SPEECH_READER_INPUT: JSON.stringify({
                pgUrl: PG_URL,
                schema: platformDb.schema,
                target,
                objects: SPEECH_ARTIFACTS.map((a) => ({ sha256: a.sha256 })),
              }),
            },
          },
        );
        const [stdout, stderr] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
        ]);
        expect({ code: await proc.exited, stderr }).toEqual({
          code: 0,
          stderr: expect.any(String),
        });
        const lastLine = stdout.trim().split("\n").at(-1) ?? "";
        const output = ReaderOutputSchema.parse(JSON.parse(lastLine));
        expect(output.pid).not.toBe(process.pid);
        for (const artifact of SPEECH_ARTIFACTS) {
          const result = output.results.find(
            (r) => r.sha256 === artifact.sha256,
          );
          expect(result?.actualSha256).toBe(artifact.sha256);
          expect(result?.size).toBe(artifact.size);
          expect(result?.adapterId).toBe(target.adapterId);
        }
        expect(output.peakLiveGrowthBytes).toBeLessThan(MAX_LIVE_GROWTH_BYTES);
        expect(output.peakRssGrowthBytes).toBeLessThan(
          MAX_READ_RSS_GROWTH_BYTES,
        );
        outputs[label] = {
          pid: output.pid,
          ...describeMemory(output),
          hashes: output.results.map((r) => r.actualSha256),
        };
      }
      report.secondProcess = outputs;
    }, 300_000);
  },
);
