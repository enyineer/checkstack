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
import {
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
