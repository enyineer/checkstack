import { defineMessages } from "@checkstack/common";
/**
 * The verified download service against REAL local HTTP(S) servers: mirror
 * rewrite, credentials, fallback, retries, resume, checksum / size
 * verification and typed errors. No mocks of the transport.
 */
import net from "node:net";
import { afterEach, describe, expect, it } from "bun:test";
import { selfSignedTls } from "@checkstack/test-utils-backend";
import { DownloadError } from "@checkstack/outbound-proxy-backend-api";
import { createNetworkService } from "./network-service";
import {
  createConfigStore,
  makeBody,
  mirrorRule,
  readAll,
  sha256Of,
} from "./test-support";

type Server = ReturnType<typeof Bun.serve>;
const servers: Server[] = [];
function serve(options: {
  fetch: (request: Request) => Response | Promise<Response>;
  tls?: { key: string; cert: string };
}): Server {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, ...options });
  servers.push(server);
  return server;
}
afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop(true);
});

const BODY = makeBody(300_000);
const SHA = sha256Of(BODY);
const FAST = {
  maxAttemptsPerCandidate: 3,
  maxResumes: 4,
  baseDelayMs: 1,
  maxDelayMs: 2,
  connectTimeoutMs: 5000,
  stallTimeoutMs: 5000,
};

function build({
  store,
  secrets = {},
  tuning = FAST,
}: {
  store: ReturnType<typeof createConfigStore>;
  secrets?: Record<string, string>;
  tuning?: typeof FAST;
}) {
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
    userAgent: () => "checkstack-test",
    tuning,
    sleep: async () => {},
  });
}

/** A file server honoring Range. */
interface Seen {
  method: string;
  path: string;
  headers: Headers;
}

function fileServer({
  onRequest,
  body = BODY,
}: {
  onRequest?: (request: Request) => Response | undefined;
  body?: Uint8Array<ArrayBuffer>;
} = {}): { server: Server; requests: Seen[] } {
  const requests: Seen[] = [];
  const server = serve({
    fetch(request) {
      requests.push({
        method: request.method,
        path: new URL(request.url).pathname,
        headers: new Headers(request.headers),
      });
      const custom = onRequest?.(request);
      if (custom) return custom;
      const range = /^bytes=(\d+)-$/.exec(request.headers.get("range") ?? "");
      if (range) {
        const start = Number(range[1]);
        return new Response(body.slice(start), {
          status: 206,
          headers: {
            "content-range": `bytes ${start}-${body.length - 1}/${body.length}`,
          },
        });
      }
      return new Response(body);
    },
  });
  return { server, requests };
}

async function failureOf(promise: Promise<unknown>): Promise<DownloadError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DownloadError) return error;
    throw error;
  }
  throw new Error("expected a DownloadError");
}

describe("mirror rules and credentials", () => {
  it("sends the download to the mirror (rewritten path) and verifies the bytes", async () => {
    const mirror = fileServer();
    const upstream = "http://upstream.invalid/models/small.bin";
    const store = createConfigStore({
      rules: [
        mirrorRule({
          match: "http://upstream.invalid/models",
          replaceWith: `http://127.0.0.1:${mirror.server.port}/repo/hf`,
        }),
      ],
    });
    const service = build({ store });

    const stream = await service.fetchVerified({
      url: upstream,
      sha256: SHA,
      size: BODY.length,
    });
    const bytes = await readAll(stream);

    expect(sha256Of(bytes)).toBe(SHA);
    expect(mirror.requests[0]!.path).toBe("/repo/hf/small.bin");
  });

  it("applies the first enabled matching rule and ignores disabled ones", async () => {
    const first = fileServer();
    const second = fileServer();
    const store = createConfigStore({
      rules: [
        mirrorRule({
          id: "off",
          enabled: false,
          match: "http://up.invalid",
          replaceWith: `http://127.0.0.1:${second.server.port}`,
        }),
        mirrorRule({
          id: "on",
          match: "http://up.invalid",
          replaceWith: `http://127.0.0.1:${first.server.port}`,
        }),
      ],
    });
    await readAll(
      await build({ store }).fetchVerified({
        url: "http://up.invalid/a.bin",
        sha256: SHA,
      }),
    );
    expect(first.requests).toHaveLength(1);
    expect(second.requests).toHaveLength(0);
  });

  it("sends Basic credentials resolved from the named secret, and only to the mirror", async () => {
    const mirror = fileServer({
      onRequest: (request) =>
        request.headers.get("authorization") ===
        `Basic ${Buffer.from("svc:s3cret").toString("base64")}`
          ? undefined
          : new Response("no", { status: 401 }),
    });
    const store = createConfigStore({
      rules: [
        mirrorRule({
          match: "http://up.invalid",
          replaceWith: `http://127.0.0.1:${mirror.server.port}`,
          credentialsSecretName: "mirror-cred",
        }),
      ],
    });
    const service = build({ store, secrets: { "mirror-cred": "svc:s3cret" } });
    const bytes = await readAll(
      await service.fetchVerified({
        url: "http://up.invalid/a.bin",
        sha256: SHA,
      }),
    );
    expect(sha256Of(bytes)).toBe(SHA);

    // The plan says credentials are sent, but never shows them.
    const plan = await service.planDownload({ url: "http://up.invalid/a.bin" });
    expect(plan.candidates[0]?.sendsCredentials).toBe(true);
    expect(JSON.stringify(plan)).not.toContain("s3cret");
  });

  it("sends a Bearer token for a bearer rule", async () => {
    const mirror = fileServer({
      onRequest: (request) =>
        request.headers.get("authorization") === "Bearer tok-123"
          ? undefined
          : new Response("no", { status: 401 }),
    });
    const store = createConfigStore({
      rules: [
        mirrorRule({
          match: "http://up.invalid",
          replaceWith: `http://127.0.0.1:${mirror.server.port}`,
          credentialsSecretName: "tok",
          credentialsScheme: "bearer",
        }),
      ],
    });
    const bytes = await readAll(
      await build({ store, secrets: { tok: "tok-123" } }).fetchVerified({
        url: "http://up.invalid/a",
        sha256: SHA,
      }),
    );
    expect(sha256Of(bytes)).toBe(SHA);
  });

  it("reports a wrong credential as unauthorized with the mirror URL and rule", async () => {
    const mirror = fileServer({
      onRequest: () => new Response("no", { status: 401 }),
    });
    const store = createConfigStore({
      allowDirectFallback: false,
      rules: [
        mirrorRule({
          id: "corp",
          match: "http://up.invalid",
          replaceWith: `http://127.0.0.1:${mirror.server.port}/m`,
          credentialsSecretName: "c",
        }),
      ],
    });
    const error = await failureOf(
      build({ store, secrets: { c: "u:p" } }).fetchVerified({
        url: "http://up.invalid/x.bin",
        sha256: SHA,
      }),
    );
    expect(error.kind).toBe("unauthorized");
    expect(error.effectiveUrl).toBe(
      `http://127.0.0.1:${mirror.server.port}/m/x.bin`,
    );
    expect(error.originalUrl).toBe("http://up.invalid/x.bin");
    expect(error.mirrorRuleId).toBe("corp");
    expect(error.mirrorUsed).toBe(true);
    expect(error.hint).toContain("secret");
  });

  it("fails with a config error when the credential secret cannot be read", async () => {
    const mirror = fileServer();
    const store = createConfigStore({
      allowDirectFallback: false,
      rules: [
        mirrorRule({
          match: "http://up.invalid",
          replaceWith: `http://127.0.0.1:${mirror.server.port}`,
          credentialsSecretName: "gone",
        }),
      ],
    });
    const error = await failureOf(
      build({ store }).fetchVerified({
        url: "http://up.invalid/x",
        sha256: SHA,
      }),
    );
    expect(error.kind).toBe("config");
    expect(error.message).toContain("gone");
    expect(mirror.requests).toHaveLength(0);
  });

  it("drops the mirror credentials when the mirror redirects to another origin", async () => {
    const cdn = fileServer();
    const mirror = fileServer({
      onRequest: () =>
        new Response(null, {
          status: 302,
          headers: { location: `http://127.0.0.1:${cdn.server.port}/blob` },
        }),
    });
    const store = createConfigStore({
      rules: [
        mirrorRule({
          match: "http://up.invalid",
          replaceWith: `http://127.0.0.1:${mirror.server.port}`,
          credentialsSecretName: "c",
        }),
      ],
    });
    const bytes = await readAll(
      await build({ store, secrets: { c: "u:p" } }).fetchVerified({
        url: "http://up.invalid/x",
        sha256: SHA,
      }),
    );
    expect(sha256Of(bytes)).toBe(SHA);
    expect(mirror.requests[0]!.headers.get("authorization")).toStartWith(
      "Basic ",
    );
    expect(cdn.requests[0]!.headers.get("authorization")).toBeNull();
  });
});

describe("upstream fallback", () => {
  const rules = (mirrorPort: number) => [
    mirrorRule({
      id: "m",
      match: "http://127.0.0.1:1",
      replaceWith: `http://127.0.0.1:${mirrorPort}`,
    }),
  ];

  it("falls back to the original URL when the mirror does not have the file", async () => {
    const mirror = fileServer({
      onRequest: () => new Response("none", { status: 404 }),
    });
    const upstream = fileServer();
    const store = createConfigStore({
      rules: [
        mirrorRule({
          match: `http://127.0.0.1:${upstream.server.port}`,
          replaceWith: `http://127.0.0.1:${mirror.server.port}`,
        }),
      ],
    });
    const bytes = await readAll(
      await build({ store }).fetchVerified({
        url: `http://127.0.0.1:${upstream.server.port}/a.bin`,
        sha256: SHA,
      }),
    );
    expect(sha256Of(bytes)).toBe(SHA);
    expect(mirror.requests).toHaveLength(1);
    expect(upstream.requests).toHaveLength(1);
  });

  it("never contacts the upstream when fallback is off", async () => {
    const mirror = fileServer({
      onRequest: () => new Response("none", { status: 404 }),
    });
    const upstream = fileServer();
    const store = createConfigStore({
      allowDirectFallback: false,
      rules: [
        mirrorRule({
          match: `http://127.0.0.1:${upstream.server.port}`,
          replaceWith: `http://127.0.0.1:${mirror.server.port}`,
        }),
      ],
    });
    const error = await failureOf(
      build({ store }).fetchVerified({
        url: `http://127.0.0.1:${upstream.server.port}/a.bin`,
        sha256: SHA,
      }),
    );
    expect(error.kind).toBe("not-found");
    expect(error.mirrorUsed).toBe(true);
    expect(upstream.requests).toHaveLength(0);
    expect(error.attempts).toHaveLength(1);
    void rules;
  });
});

describe("retries and resume", () => {
  it("retries a 503 with backoff and succeeds", async () => {
    let calls = 0;
    const { server } = fileServer({
      onRequest: () =>
        ++calls <= 2 ? new Response("busy", { status: 503 }) : undefined,
    });
    const bytes = await readAll(
      await build({ store: createConfigStore() }).fetchVerified({
        url: `http://127.0.0.1:${server.port}/a.bin`,
        sha256: SHA,
      }),
    );
    expect(sha256Of(bytes)).toBe(SHA);
    expect(calls).toBe(3);
  });

  it("gives up after the attempt budget with the last status", async () => {
    const { server, requests } = fileServer({
      onRequest: () => new Response("busy", { status: 503 }),
    });
    const error = await failureOf(
      build({ store: createConfigStore() }).fetchVerified({
        url: `http://127.0.0.1:${server.port}/a.bin`,
        sha256: SHA,
      }),
    );
    expect(error.kind).toBe("http");
    expect(error.status).toBe(503);
    expect(requests).toHaveLength(FAST.maxAttemptsPerCandidate);
  });

  it("does not retry a 404", async () => {
    const { server, requests } = fileServer({
      onRequest: () => new Response("x", { status: 404 }),
    });
    const error = await failureOf(
      build({ store: createConfigStore() }).fetchVerified({
        url: `http://127.0.0.1:${server.port}/a.bin`,
        sha256: SHA,
      }),
    );
    expect(error.kind).toBe("not-found");
    expect(requests).toHaveLength(1);
  });

  it("resumes with a Range request after the connection drops mid-stream", async () => {
    let first = true;
    const requests: Seen[] = [];
    const server = serve({
      fetch(request) {
        requests.push({
          method: request.method,
          path: new URL(request.url).pathname,
          headers: new Headers(request.headers),
        });
        const range = /^bytes=(\d+)-$/.exec(request.headers.get("range") ?? "");
        if (range) {
          const start = Number(range[1]);
          return new Response(BODY.slice(start), {
            status: 206,
            headers: {
              "content-range": `bytes ${start}-${BODY.length - 1}/${BODY.length}`,
            },
          });
        }
        if (first) {
          first = false;
          // Send 100 kB then break the connection.
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(BODY.slice(0, 100_000));
            },
            pull(controller) {
              return new Promise<void>((resolve) =>
                setTimeout(() => {
                  controller.error(new Error("drop"));
                  resolve();
                }, 20),
              );
            },
          });
          return new Response(stream, {
            headers: { "content-length": String(BODY.length) },
          });
        }
        return new Response(BODY);
      },
    });
    const progress: number[] = [];
    const stream = await build({ store: createConfigStore() }).fetchVerified({
      url: `http://127.0.0.1:${server.port}/a.bin`,
      sha256: SHA,
      size: BODY.length,
      onProgress: ({ receivedBytes }) => progress.push(receivedBytes),
    });
    const bytes = await readAll(stream);

    expect(sha256Of(bytes)).toBe(SHA);
    expect(requests.length).toBeGreaterThanOrEqual(2);
    expect(requests.at(-1)!.headers.get("range")).toMatch(/^bytes=\d+-$/);
    expect(progress.at(-1)).toBe(BODY.length);
  });

  it("resumes against a server that ignores Range by skipping the delivered prefix", async () => {
    let first = true;
    const server = serve({
      fetch() {
        if (first) {
          first = false;
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(BODY.slice(0, 120_000));
            },
            pull(controller) {
              return new Promise<void>((resolve) =>
                setTimeout(() => {
                  controller.error(new Error("drop"));
                  resolve();
                }, 20),
              );
            },
          });
          return new Response(stream, {
            headers: { "content-length": String(BODY.length) },
          });
        }
        return new Response(BODY); // always the whole file, 200
      },
    });
    const bytes = await readAll(
      await build({ store: createConfigStore() }).fetchVerified({
        url: `http://127.0.0.1:${server.port}/a.bin`,
        sha256: SHA,
        size: BODY.length,
      }),
    );
    expect(sha256Of(bytes)).toBe(SHA);
    expect(bytes.length).toBe(BODY.length);
  });
});

describe("slow but steady downloads", () => {
  const SIZE = 12_000;
  const file = makeBody(SIZE);
  /** Sends `file` from the asked offset, one part every 40 ms, `parts` per answer. */
  const steady = ({ parts, ranges }: { parts: number; ranges: boolean }) => {
    const seen: number[] = [];
    const server = serve({
      fetch(request) {
        const range = ranges ? request.headers.get("range") : null;
        const from = range ? Number(/\d+/.exec(range)![0]) : 0;
        seen.push(from);
        let sent = 0;
        return new Response(
          new ReadableStream<Uint8Array>({
            async pull(controller) {
              await Bun.sleep(40);
              if (sent === parts) return controller.error(new Error("drop"));
              const at = from + sent * 1000;
              controller.enqueue(file.slice(at, at + 1000));
              sent += 1;
              if (at + 1000 >= SIZE) controller.close();
            },
          }),
          { status: range ? 206 : 200 },
        );
      },
    });
    const download = async () =>
      readAll(
        await build({
          store: createConfigStore(),
          tuning: { ...FAST, connectTimeoutMs: 200 },
        }).fetchVerified({
          url: `http://127.0.0.1:${server.port}/model.bin`,
          sha256: sha256Of(file),
          size: SIZE,
        }),
      );
    return { seen, download };
  };

  it("lets a body take longer than the time to the headers", async () => {
    const { seen, download } = steady({ parts: 12, ranges: false });
    expect((await download()).length).toBe(SIZE);
    expect(seen).toEqual([0]);
  });

  it("keeps resuming while every connection brings new bytes", async () => {
    const { seen, download } = steady({ parts: 1, ranges: true });
    expect((await download()).length).toBe(SIZE);
    expect(seen).toHaveLength(12);
  });

  it("gives up when resuming brings nothing new", async () => {
    const { seen, download } = steady({ parts: 1, ranges: false });
    await expect(download()).rejects.toThrow();
    expect(seen.length).toBeLessThanOrEqual(FAST.maxResumes + 1);
  });
});

describe("verification", () => {
  it("errors the stream with checksum-mismatch when the bytes are not the pinned file", async () => {
    const tampered = makeBody(BODY.length);
    tampered[1000] = tampered[1000]! ^ 0xff;
    const { server } = fileServer({ body: tampered });
    const stream = await build({ store: createConfigStore() }).fetchVerified({
      url: `http://127.0.0.1:${server.port}/a.bin`,
      sha256: SHA,
      size: BODY.length,
    });
    const error = await failureOf(readAll(stream));
    expect(error.kind).toBe("checksum-mismatch");
    expect(error.message).toContain(SHA);
    expect(error.hint).toContain("discarded");
  });

  it("rejects up front when Content-Length contradicts the pinned size", async () => {
    const { server } = fileServer({ body: makeBody(BODY.length + 10) });
    const error = await failureOf(
      build({ store: createConfigStore() }).fetchVerified({
        url: `http://127.0.0.1:${server.port}/a.bin`,
        sha256: SHA,
        size: BODY.length,
      }),
    );
    expect(error.kind).toBe("size-mismatch");
  });

  it("cuts a body that grows past the pinned size without buffering it", async () => {
    const server = serve({
      fetch() {
        const chunk = new Uint8Array(65_536);
        let sent = 0;
        return new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              controller.enqueue(chunk);
              sent += chunk.length;
              if (sent > 5_000_000) controller.close();
            },
          }),
        );
      },
    });
    const stream = await build({ store: createConfigStore() }).fetchVerified({
      url: `http://127.0.0.1:${server.port}/a.bin`,
      sha256: SHA,
      size: 100_000,
    });
    const error = await failureOf(readAll(stream));
    expect(error.kind).toBe("size-mismatch");
  });

  it("rejects a malformed pin or URL before any request", async () => {
    const service = build({ store: createConfigStore() });
    expect(
      (
        await failureOf(
          service.fetchVerified({ url: "http://x.invalid/a", sha256: "abc" }),
        )
      ).kind,
    ).toBe("config");
    expect(
      (
        await failureOf(
          service.fetchVerified({ url: "file:///etc/passwd", sha256: SHA }),
        )
      ).kind,
    ).toBe("config");
  });

  it("stops when the caller aborts", async () => {
    const controller = new AbortController();
    const server = serve({
      fetch: () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull: () => new Promise(() => {}),
          }),
        ),
    });
    controller.abort();
    const error = await failureOf(
      build({ store: createConfigStore() }).fetchVerified({
        url: `http://127.0.0.1:${server.port}/a`,
        sha256: SHA,
        signal: controller.signal,
      }),
    );
    expect(error.kind).toBe("aborted");
  });
});

describe("trusted certificates", () => {
  it("fails with tls-untrusted and the add-a-CA hint, then succeeds once the CA is added (no restart)", async () => {
    const material = selfSignedTls({ hosts: ["localhost", "127.0.0.1"] });
    const server = serve({
      tls: { key: material.key, cert: material.cert },
      fetch: () => new Response(BODY),
    });
    const url = `https://localhost:${server.port}/a.bin`;
    const store = createConfigStore();
    // ONE service instance whose configuration is read per call.
    const service = build({ store });

    const refused = await failureOf(
      service.fetchVerified({ url, sha256: SHA }),
    );
    expect(refused.kind).toBe("tls-untrusted");
    expect(refused.hint).toContain("Trusted certificates");

    store.config.trustedPem = [material.ca];
    const bytes = await readAll(
      await service.fetchVerified({ url, sha256: SHA }),
    );
    expect(sha256Of(bytes)).toBe(SHA);
  });
});

describe("tests and plan", () => {
  it("probes the mirror and the original of a download URL", async () => {
    const mirror = fileServer();
    const store = createConfigStore({
      rules: [
        mirrorRule({
          id: "m",
          match: "http://up.invalid",
          replaceWith: `http://127.0.0.1:${mirror.server.port}`,
        }),
      ],
    });
    const result = await build({ store }).testDownload({
      url: "http://up.invalid/a.bin",
    });
    expect(result.plan.candidates.map((c) => c.direct)).toEqual([false, true]);
    expect(result.probes[0]).toMatchObject({
      ok: true,
      status: 200,
      mirrorRuleId: "m",
    });
    expect(result.probes[1]).toMatchObject({
      ok: false,
      kind: "dns",
      direct: true,
    });
    expect(result.probes[1]?.hint).toBeDefined();
  });

  it("tests one rule in isolation, even when it is disabled", async () => {
    const mirror = fileServer();
    const store = createConfigStore({
      rules: [
        mirrorRule({
          id: "m",
          enabled: false,
          match: "http://up.invalid/p",
          replaceWith: `http://127.0.0.1:${mirror.server.port}/q`,
        }),
      ],
    });
    const service = build({ store });
    const result = await service.testMirrorRule({
      ruleId: "m",
      sampleUrl: "http://up.invalid/p/file",
    });
    expect(result.probes).toHaveLength(1);
    expect(result.probes[0]).toMatchObject({ ok: true });
    expect(mirror.requests[0]!.path).toBe("/q/file");
    expect(mirror.requests[0]!.method).toBe("HEAD");
    await expect(service.testMirrorRule({ ruleId: "nope" })).rejects.toThrow(
      "not saved",
    );
  });

  it("describes the proxy of a plan without credentials", async () => {
    const store = createConfigStore({
      proxyUrl: "http://user:pw@proxy.corp.example:3128",
    });
    const plan = await build({ store }).planDownload({
      url: "https://example.com/a",
    });
    expect(plan.proxy).toEqual({
      used: true,
      host: "proxy.corp.example:3128",
      source: "settings",
    });
    expect(JSON.stringify(plan)).not.toContain("pw");
  });
});

describe("TLS host test", () => {
  it("reports the presented chain and that it does not validate without the CA, then does with it", async () => {
    const material = selfSignedTls({
      hosts: ["localhost", "127.0.0.1"],
      commonName: "Intercept Root",
    });
    const server = serve({
      tls: { key: material.key, cert: material.cert },
      fetch: () => new Response("x"),
    });
    const store = createConfigStore();
    const service = build({ store });

    const before = await service.testTlsHost({
      host: "127.0.0.1",
      port: server.port!,
    });
    expect(before.validates).toBe(false);
    expect(before.chain[0]?.subject).toContain("Intercept Root");
    expect(before.error).toBeDefined();
    expect(before.hint).toContain("Trusted certificates");

    store.config.trustedPem = [material.ca];
    const after = await service.testTlsHost({
      host: "127.0.0.1",
      port: server.port!,
    });
    expect(after.validates).toBe(true);
    expect(after.error).toBeUndefined();
  });
});

describe("offline artifacts", () => {
  it("lists registered artifacts with the mirror URL and exports a manifest and script", async () => {
    const store = createConfigStore({
      rules: [
        mirrorRule({
          id: "m",
          match: "https://huggingface.co",
          replaceWith: "https://nexus.corp.example/repository/hf",
        }),
      ],
    });
    const service = createNetworkService({
      loadConfig: store.load,
      secrets: { resolveSecret: async () => "x" },
      listArtifacts: () => [
        {
          id: "voice.speech-models",
          owner: "voice",
          provider: {
            id: "speech-models", label: "Test label",
            list: () => [
              {
                id: "whisper-small",
                url: "https://huggingface.co/ggml/resolve/main/ggml-small.bin",
                sha256: SHA,
                size: BODY.length,
                license: "MIT",
                title: "Whisper small",
              },
              {
                id: "broken",
                url: "ftp://nope",
                sha256: "x",
                size: 1,
                license: "MIT",
              } as never,
            ],
          },
        },
      ],
      userAgent: () => "t",
    });
    const list = await service.listOfflineArtifacts();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      owner: "voice",
      filename: "ggml-small.bin",
      effectiveUrl:
        "https://nexus.corp.example/repository/hf/ggml/resolve/main/ggml-small.bin",
    });
    const bundle = await service.exportOfflineBundle();
    expect(bundle.artifactCount).toBe(1);
    expect(JSON.parse(bundle.manifest).artifacts[0].sha256).toBe(SHA);
    expect(bundle.script).toContain("CHECKSUM MISMATCH");
  });
});

describe("offline artifacts: translatable titles", () => {
  it("resolves a MessageRef title to its text and keeps a plain string", async () => {
    const messages = defineMessages({
      plugin: { pluginId: "voice" },
      messages: { whisper: "Whisper small" },
    });
    const service = createNetworkService({
      loadConfig: createConfigStore({}).load,
      secrets: { resolveSecret: async () => "x" },
      listArtifacts: () => [
        {
          id: "voice.models",
          owner: "voice",
          provider: {
            id: "models", label: "Test label",
            list: () => [
              {
                id: "a",
                url: "https://h.example/a.bin",
                sha256: SHA,
                size: 1,
                license: "MIT",
                title: messages.whisper,
              },
              {
                id: "b",
                url: "https://h.example/b.bin",
                sha256: SHA,
                size: 1,
                license: "MIT",
                title: "Plain",
              },
            ],
          },
        },
      ],
      userAgent: () => "t",
    });
    const list = await service.listOfflineArtifacts();
    expect(list.map((a) => a.title)).toEqual(["Whisper small", "Plain"]);
  });
});

describe("offline artifacts: shared files", () => {
  it("lists a file several entries share once per group, and downloads it once", async () => {
    const item = (id: string) => ({
      id,
      url: "https://h.example/shared.onnx",
      sha256: SHA,
      size: 1,
      license: "MIT",
      title: "Shared model",
      group: id === "other" ? "Other engine" : "Engine",
    });
    const service = createNetworkService({
      loadConfig: createConfigStore({}).load,
      secrets: { resolveSecret: async () => "x" },
      listArtifacts: () => [
        {
          id: "voice.models",
          owner: "voice",
          provider: {
            id: "models",
            label: "Speech library",
            list: () => [item("entry-a"), item("entry-b"), item("other")],
          },
        },
      ],
      userAgent: () => "t",
    });
    const list = await service.listOfflineArtifacts();
    // Once per thing it belongs to, and only once in what is downloaded.
    expect(list.map((file) => file.group)).toEqual(["Engine", "Other engine"]);
    expect(list[0]?.ownerLabel).toBe("Speech library");
    expect((await service.exportOfflineBundle()).artifactCount).toBe(1);
  });
});

describe("proxy failures", () => {
  it("types a 407 from the proxy as proxy-auth with the credentials hint (plain HTTP)", async () => {
    const proxy = serve({
      fetch: () =>
        new Response("auth", {
          status: 407,
          headers: { "proxy-authenticate": 'Basic realm="x"' },
        }),
    });
    const store = createConfigStore({
      proxyUrl: `http://127.0.0.1:${proxy.port}`,
    });
    const error = await failureOf(
      build({ store }).fetchVerified({
        url: "http://target.invalid/a.bin",
        sha256: SHA,
      }),
    );
    expect(error.kind).toBe("proxy-auth");
    expect(error.hint).toContain("user:password");
  });

  it("types a refused CONNECT 407 as proxy-auth (HTTPS through the proxy)", async () => {
    const proxy = net.createServer((socket) => {
      socket.once("data", () => {
        socket.end(
          "HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic\r\nContent-Length: 0\r\n\r\n",
        );
      });
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    try {
      const port = (proxy.address() as net.AddressInfo).port;
      const store = createConfigStore({ proxyUrl: `http://127.0.0.1:${port}` });
      const error = await failureOf(
        build({ store }).fetchVerified({
          url: "https://target.invalid/a.bin",
          sha256: SHA,
        }),
      );
      expect(error.kind).toBe("proxy-auth");
    } finally {
      proxy.close();
    }
  });

  it("blames an unreachable proxy, not the origin", async () => {
    const store = createConfigStore({ proxyUrl: "http://127.0.0.1:1" });
    const error = await failureOf(
      build({ store }).fetchVerified({
        url: "http://target.invalid/a.bin",
        sha256: SHA,
      }),
    );
    expect(error.kind).toBe("proxy");
  });

  it("goes direct for a host on the no-proxy list", async () => {
    const { server } = fileServer();
    const store = createConfigStore({
      proxyUrl: "http://127.0.0.1:1",
      noProxy: "127.0.0.1",
    });
    const bytes = await readAll(
      await build({ store }).fetchVerified({
        url: `http://127.0.0.1:${server.port}/a.bin`,
        sha256: SHA,
      }),
    );
    expect(sha256Of(bytes)).toBe(SHA);
  });
});
