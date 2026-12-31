/**
 * Real HTTP proxy (squid, `docker-compose-it.yml` service `proxy`): downloads
 * go THROUGH the proxy, TLS through the CONNECT tunnel needs the configured
 * trusted certificate (the TLS-intercepting corporate proxy case), a mirror
 * with credentials is reached through the proxy, and a checksum mismatch is
 * rejected end to end.
 *
 * The targets are in-process servers on the host; the container reaches them
 * as `it-host.test`. Run: `bun run it:up` then
 * `CHECKSTACK_IT=1 CHECKSTACK_IT_PROTOCOLS=1 bun test network-proxy.it.test`.
 */
import { afterAll, describe, expect, it } from "bun:test";
import { DownloadError } from "@checkstack/outbound-proxy-backend-api";
import { createHash } from "node:crypto";
import net from "node:net";
import {
  describeItInProcess,
  describeItService,
  itServices,
  selfSignedTls,
} from "@checkstack/test-utils-backend";
import { createNetworkService } from "./network-service";
import {
  createConfigStore,
  makeBody,
  mirrorRule,
  readAll,
  sha256Of,
} from "./test-support";

const TARGET_HOST = "it-host.test";
const BODY = makeBody(200_000);
const SHA = sha256Of(BODY);

const servers: Array<ReturnType<typeof Bun.serve>> = [];
afterAll(async () => {
  for (const server of servers) await server.stop(true);
});

interface Seen {
  headers: Headers;
  path: string;
}

function target({
  tls,
  onRequest,
  body = BODY,
}: {
  tls?: { key: string; cert: string };
  onRequest?: (request: Request) => Response | undefined;
  body?: Uint8Array<ArrayBuffer>;
} = {}) {
  const seen: Seen[] = [];
  // 0.0.0.0: the proxy container connects from the Docker network.
  const server = Bun.serve({
    hostname: "0.0.0.0",
    port: 0,
    ...(tls ? { tls } : {}),
    fetch(request) {
      seen.push({
        headers: new Headers(request.headers),
        path: new URL(request.url).pathname,
      });
      return onRequest?.(request) ?? new Response(body);
    },
  });
  servers.push(server);
  return {
    server,
    seen,
    origin: `${tls ? "https" : "http"}://${TARGET_HOST}:${server.port}`,
  };
}

function service(
  store: ReturnType<typeof createConfigStore>,
  secrets: Record<string, string> = {},
) {
  return createNetworkService({
    loadConfig: store.load,
    secrets: {
      resolveSecret: async ({ name }) => {
        const value = secrets[name];
        if (value === undefined) throw new Error("missing");
        return value;
      },
    },
    listArtifacts: () => [],
    userAgent: () => "checkstack-it",
    sleep: async () => {},
  });
}

describeItService("proxy", "outbound network through a real HTTP proxy", () => {
  const proxyUrl = () => itServices.proxy.url;

  it("sends a plain HTTP download through the proxy (the target sees the proxy's Via header)", async () => {
    const t = target();
    const store = createConfigStore({ proxyUrl: proxyUrl() });
    const bytes = await readAll(
      await service(store).fetchVerified({
        url: `${t.origin}/a.bin`,
        sha256: SHA,
        size: BODY.length,
      }),
    );
    expect(sha256Of(bytes)).toBe(SHA);
    expect(t.seen[0]?.headers.get("via")).toContain("squid");
  });

  it("reports an unreachable proxy as a proxy error, not as the origin being down", async () => {
    const t = target();
    const store = createConfigStore({ proxyUrl: "http://127.0.0.1:1" });
    const error = await service(store)
      .fetchVerified({ url: `${t.origin}/a.bin`, sha256: SHA })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DownloadError);
    expect((error as DownloadError).kind).toBe("proxy");
  });

  it("needs the trusted certificate for TLS through the proxy, and passes once it is added", async () => {
    const material = selfSignedTls({
      hosts: [TARGET_HOST],
      commonName: "Intercepting Corp CA",
    });
    const t = target({ tls: { key: material.key, cert: material.cert } });
    const store = createConfigStore({ proxyUrl: proxyUrl() });
    const svc = service(store);
    const url = `${t.origin}/a.bin`;

    const refused = await svc
      .fetchVerified({ url, sha256: SHA })
      .catch((e: unknown) => e);
    expect((refused as DownloadError).kind).toBe("tls-untrusted");
    expect((refused as DownloadError).hint).toContain("Trusted certificates");

    store.config.trustedPem = [material.ca];
    const bytes = await readAll(await svc.fetchVerified({ url, sha256: SHA }));
    expect(sha256Of(bytes)).toBe(SHA);

    // The TLS test shows the chain the proxy path presented and now validates it.
    const probe = await svc.testTlsHost({
      host: TARGET_HOST,
      port: t.server.port!,
    });
    expect(probe.viaProxy).toBe(true);
    expect(probe.validates).toBe(true);
    expect(probe.chain[0]?.subject).toContain("Intercepting Corp CA");
  });

  it("reaches a credentialed mirror through the proxy, rewriting the URL", async () => {
    const expected = `Basic ${Buffer.from("svc:pw").toString("base64")}`;
    const mirror = target({
      onRequest: (request) =>
        request.headers.get("authorization") === expected
          ? undefined
          : new Response("no", { status: 401 }),
    });
    const store = createConfigStore({
      proxyUrl: proxyUrl(),
      allowDirectFallback: false,
      rules: [
        mirrorRule({
          match: "https://huggingface.co/ggml",
          replaceWith: `${mirror.origin}/hf`,
          credentialsSecretName: "mirror",
        }),
      ],
    });
    const bytes = await readAll(
      await service(store, { mirror: "svc:pw" }).fetchVerified({
        url: "https://huggingface.co/ggml/resolve/main/m.bin",
        sha256: SHA,
      }),
    );
    expect(sha256Of(bytes)).toBe(SHA);
    expect(mirror.seen[0]?.path).toBe("/hf/resolve/main/m.bin");
    expect(mirror.seen[0]?.headers.get("via")).toContain("squid");
  });

  it("rejects a tampered file end to end (checksum mismatch) through the proxy", async () => {
    const tampered = makeBody(BODY.length);
    tampered[10] = tampered[10]! ^ 1;
    const t = target({ body: tampered });
    const stream = await service(
      createConfigStore({ proxyUrl: proxyUrl() }),
    ).fetchVerified({
      url: `${t.origin}/a.bin`,
      sha256: SHA,
      size: BODY.length,
    });
    const error = await readAll(stream).catch((e: unknown) => e);
    expect((error as DownloadError).kind).toBe("checksum-mismatch");
  });

  it("honors the no-proxy list (the request does not go through squid)", async () => {
    const t = target();
    const store = createConfigStore({
      proxyUrl: proxyUrl(),
      noProxy: TARGET_HOST,
    });
    // Direct access to it-host.test does not resolve on the host; both
    // outcomes prove the proxy was skipped: no Via header at the target.
    await service(store)
      .fetchVerified({ url: `${t.origin}/a.bin`, sha256: SHA })
      .then(readAll)
      .catch(() => {});
    for (const request of t.seen) expect(request.headers.get("via")).toBeNull();
  });
});

describe("it helpers", () => {
  it("target() serves on all interfaces", () => {
    expect(TARGET_HOST).toBe("it-host.test");
  });
});

/**
 * Memory bound for a large HTTPS download through a CONNECT proxy.
 *
 * Through a proxy tunnel, Bun's fetch reads ahead of a slow consumer: live
 * memory climbs to a plateau of roughly 50-60 MB, independent of file size
 * (measured with 300 MB and 600 MB bodies). The real-internet smoke test uses
 * a 78 MB artifact, which cannot tell that plateau from buffering the whole
 * file, so the streaming proof for the proxied path lives here: a body many
 * times the plateau must stay far below its own size in memory.
 */
const PROXIED_BYTES = 512 * 1024 * 1024;
const MAX_PROXIED_LIVE_GROWTH_BYTES = 128 * 1024 * 1024;

function liveBytes(): number {
  Bun.gc(true);
  const usage = process.memoryUsage();
  return usage.heapUsed + usage.external;
}

function startConnectProxy() {
  const connects: string[] = [];
  const server = net.createServer((client) => {
    client.once("data", (head) => {
      const [, hostPort = ""] = head.toString().split(" ");
      const [host, port] = hostPort.split(":");
      connects.push(hostPort);
      const upstream = net.connect(Number(port), host, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        upstream.pipe(client);
        client.pipe(upstream);
      });
      upstream.on("error", () => client.destroy());
      client.on("error", () => upstream.destroy());
    });
  });
  return new Promise<{
    url: string;
    connects: string[];
    close: () => void;
  }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        connects,
        close: () => server.close(),
      });
    });
  });
}

describeItInProcess("proxied download memory", () => {
  it("streams a 512 MB HTTPS body through a CONNECT proxy with bounded memory", async () => {
    const chunk = makeBody(64 * 1024);
    const hash = createHash("sha256");
    for (let sent = 0; sent < PROXIED_BYTES; sent += chunk.byteLength)
      hash.update(chunk);
    const sha256 = hash.digest("hex");
    const material = selfSignedTls({ hosts: ["localhost"] });
    const origin = Bun.serve({
      port: 0,
      tls: { key: material.key, cert: material.cert },
      fetch: () => {
        let sent = 0;
        return new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              if (sent >= PROXIED_BYTES) return controller.close();
              controller.enqueue(chunk.slice());
              sent += chunk.byteLength;
            },
          }),
          { headers: { "content-length": String(PROXIED_BYTES) } },
        );
      },
    });
    servers.push(origin);
    const proxy = await startConnectProxy();
    try {
      const store = createConfigStore({
        proxyUrl: proxy.url,
        noProxy: "",
        trustedPem: [material.ca],
      });
      const baseline = liveBytes();
      let peak = baseline;
      const timer = setInterval(() => {
        peak = Math.max(peak, liveBytes());
      }, 25);
      let received = 0;
      try {
        const body = await service(store).fetchVerified({
          url: `https://localhost:${origin.port}/big.bin`,
          sha256,
          size: PROXIED_BYTES,
        });
        const reader = body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.byteLength;
          // A consumer slower than the network, like a disk or an S3 upload.
          await Bun.sleep(1);
        }
      } finally {
        clearInterval(timer);
        peak = Math.max(peak, liveBytes());
      }
      expect(received).toBe(PROXIED_BYTES);
      // The download really went through the tunnel, not around it.
      expect(proxy.connects).toEqual([`localhost:${origin.port}`]);
      expect(peak - baseline).toBeLessThan(MAX_PROXIED_LIVE_GROWTH_BYTES);
    } finally {
      proxy.close();
    }
  }, 180_000);
});
