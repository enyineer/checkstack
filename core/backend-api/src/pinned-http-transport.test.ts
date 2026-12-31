import type { Logger } from "@checkstack/common";
import { describe, it, expect, mock, beforeAll, afterAll } from "bun:test";
import http from "node:http";
import zlib from "node:zlib";
import type { AddressInfo } from "node:net";
import { createGuardedFetch, GuardedFetchError } from "./guarded-fetch";
import type { GuardedLookupFn } from "./guarded-fetch";
import { createPinnedLookup } from "./pinned-http-transport";
import { DEFAULT_EGRESS_DENY_CIDRS } from "./ssrf-guard";

/**
 * End-to-end tests for the DEFAULT (pinned) transport of `createGuardedFetch`.
 * A local server listens on 127.0.0.1 and the test hostname `svc.test` (a
 * reserved TLD that system DNS never resolves) is mapped to it by a lookup
 * stub - so a successful request also proves the socket used the guard's
 * validated address rather than re-resolving the name.
 */

function mockLogger(): Logger {
  const logger: Logger = {
    info: mock(),
    error: mock(),
    warn: mock(),
    debug: mock(),
    child: mock(() => mockLogger()),
  };
  return logger;
}

const HOST = "svc.test";
const LOOPBACK = "127.0.0.1";
/** A loopback alias the test policy treats as "internal" (denied). */
const DENIED_LOOPBACK_ALIAS = "127.0.0.2";
const TEST_DENY = [...DEFAULT_EGRESS_DENY_CIDRS, `${DENIED_LOOPBACK_ALIAS}/32`];

interface SeenRequest {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

let server: http.Server;
let port = 0;
const seen: SeenRequest[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("utf8");
      seen.push({
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
        body,
      });
      route({ req, res, body });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

function route({
  req,
  res,
  body,
}: {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  body: string;
}): void {
  const path = (req.url ?? "/").split("?")[0];
  switch (path) {
    case "/echo": {
      res.setHeader("content-type", "application/json");
      res.setHeader("set-cookie", ["a=1; Path=/", "b=2; Path=/"]);
      res.end(
        JSON.stringify({ method: req.method, headers: req.headers, body }),
      );
      return;
    }
    case "/gzip": {
      res.setHeader("content-encoding", "gzip");
      res.end(zlib.gzipSync("hello gzip"));
      return;
    }
    case "/deflate": {
      res.setHeader("content-encoding", "deflate");
      res.end(zlib.deflateSync("hello deflate"));
      return;
    }
    case "/deflate-raw": {
      res.setHeader("content-encoding", "deflate");
      res.end(zlib.deflateRawSync("hello raw deflate"));
      return;
    }
    case "/br": {
      res.setHeader("content-encoding", "br");
      res.end(zlib.brotliCompressSync("hello brotli"));
      return;
    }
    case "/no-content": {
      res.statusCode = 204;
      res.end();
      return;
    }
    case "/redirect-303": {
      res.statusCode = 303;
      res.setHeader("location", "/echo");
      res.end();
      return;
    }
    case "/redirect-302": {
      res.statusCode = 302;
      res.setHeader("location", `http://${HOST}:${port}/echo`);
      res.end();
      return;
    }
    case "/hang": {
      // Never respond; the client's abort must tear the request down.
      return;
    }
    case "/hang-body": {
      res.writeHead(200, { "content-type": "text/plain" });
      res.write("partial");
      return;
    }
    default: {
      res.statusCode = 404;
      res.end("not found");
    }
  }
}

/** Map the test host to loopback (counting calls). */
function countingLookup(
  answers: Array<Array<{ address: string; family: number }>>,
): GuardedLookupFn & { calls: number } {
  let calls = 0;
  const lookup: GuardedLookupFn = async () => {
    const answer = answers[Math.min(calls, answers.length - 1)] ?? [];
    calls += 1;
    return answer;
  };
  return Object.defineProperty(lookup, "calls", { get: () => calls }) as
    GuardedLookupFn & { calls: number };
}

function pinnedFetch({
  lookupFn,
  maxRedirects,
}: {
  lookupFn: GuardedLookupFn;
  maxRedirects?: number;
}) {
  return createGuardedFetch({
    logger: mockLogger(),
    denyCidrs: TEST_DENY,
    lookupFn,
    // No ambient proxy env: always exercise the pinned transport.
    proxyEnv: {},
    ...(maxRedirects === undefined ? {} : { maxRedirects }),
  });
}

const toLoopback = () => countingLookup([[{ address: LOOPBACK, family: 4 }]]);

describe("createGuardedFetch pinned transport", () => {
  it("connects to the validated IP for a name system DNS cannot resolve", async () => {
    const res = await pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/echo`,
    );
    expect(res.status).toBe(200);
    expect(res.url).toBe(`http://${HOST}:${port}/echo`);
    const json = (await res.json()) as {
      method: string;
      headers: Record<string, string>;
    };
    expect(json.method).toBe("GET");
    // The Host header carries the NAME, never the pinned IP.
    expect(json.headers.host).toBe(`${HOST}:${port}`);
    // fetch's default request headers are applied.
    expect(json.headers.accept).toBe("*/*");
    expect(json.headers["accept-encoding"]).toContain("gzip");
    expect(json.headers["user-agent"]).toBeDefined();
  });

  it("resolves ONCE per hop: a rebinding second answer is never used", async () => {
    // First answer: the allowed loopback server. Any later answer: an address
    // the policy denies. The connection must use the validated first answer.
    const lookupFn = countingLookup([
      [{ address: LOOPBACK, family: 4 }],
      [{ address: DENIED_LOOPBACK_ALIAS, family: 4 }],
    ]);
    const before = seen.length;
    const res = await pinnedFetch({ lookupFn })(`http://${HOST}:${port}/echo`);
    expect(res.status).toBe(200);
    await res.text();
    expect(lookupFn.calls).toBe(1);
    expect(seen.length).toBe(before + 1);
  });

  it("refuses a rebinding name on the next hop (re-validated per hop)", async () => {
    // Hop 1 resolves to the server; the redirect hop's fresh resolution
    // rebinds to a denied address and is refused before any connection.
    const lookupFn = countingLookup([
      [{ address: LOOPBACK, family: 4 }],
      [{ address: "169.254.169.254", family: 4 }],
    ]);
    await expect(
      pinnedFetch({ lookupFn })(`http://${HOST}:${port}/redirect-302`),
    ).rejects.toBeInstanceOf(GuardedFetchError);
    expect(lookupFn.calls).toBe(2);
  });

  it("refuses when ANY of several resolved addresses is denied, without connecting", async () => {
    const lookupFn = countingLookup([
      [
        { address: LOOPBACK, family: 4 },
        { address: "169.254.169.254", family: 4 },
      ],
    ]);
    const before = seen.length;
    await expect(
      pinnedFetch({ lookupFn })(`http://${HOST}:${port}/echo`),
    ).rejects.toBeInstanceOf(GuardedFetchError);
    expect(seen.length).toBe(before);
  });

  it("refuses an IPv6-embedded metadata address from DNS", async () => {
    const lookupFn = countingLookup([
      [{ address: "::ffff:169.254.169.254", family: 6 }],
    ]);
    await expect(
      pinnedFetch({ lookupFn })(`http://${HOST}:${port}/echo`),
    ).rejects.toBeInstanceOf(GuardedFetchError);
  });

  it("preserves every set-cookie header", async () => {
    const res = await pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/echo`,
    );
    expect(res.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2; Path=/"]);
    expect(res.headers.get("content-type")).toBe("application/json");
    await res.text();
  });

  it("sends a string body with method, length, and no implicit content-type", async () => {
    const res = await pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/echo`,
      { method: "post", body: "payload", headers: { "x-custom": "1" } },
    );
    const json = (await res.json()) as {
      method: string;
      headers: Record<string, string>;
      body: string;
    };
    expect(json.method).toBe("POST");
    expect(json.body).toBe("payload");
    expect(json.headers["content-length"]).toBe("7");
    expect(json.headers["x-custom"]).toBe("1");
    expect(json.headers["content-type"]).toBeUndefined();
  });

  it("serializes URLSearchParams and Uint8Array bodies like fetch", async () => {
    const form = await pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/echo`,
      { method: "POST", body: new URLSearchParams({ a: "1", b: "two" }) },
    );
    const formJson = (await form.json()) as {
      headers: Record<string, string>;
      body: string;
    };
    expect(formJson.body).toBe("a=1&b=two");
    expect(formJson.headers["content-type"]).toContain(
      "application/x-www-form-urlencoded",
    );

    const bytes = await pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/echo`,
      { method: "PUT", body: new TextEncoder().encode("raw-bytes") },
    );
    expect(((await bytes.json()) as { body: string }).body).toBe("raw-bytes");
  });

  it("sends content-length 0 for a bodyless POST", async () => {
    const res = await pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/echo`,
      { method: "POST" },
    );
    const json = (await res.json()) as { headers: Record<string, string> };
    expect(json.headers["content-length"]).toBe("0");
    expect(json.headers["transfer-encoding"]).toBeUndefined();
  });

  it("decodes gzip, zlib deflate, raw deflate, and brotli bodies", async () => {
    const f = pinnedFetch({ lookupFn: toLoopback() });
    expect(await (await f(`http://${HOST}:${port}/gzip`)).text()).toBe(
      "hello gzip",
    );
    expect(await (await f(`http://${HOST}:${port}/deflate`)).text()).toBe(
      "hello deflate",
    );
    expect(await (await f(`http://${HOST}:${port}/deflate-raw`)).text()).toBe(
      "hello raw deflate",
    );
    expect(await (await f(`http://${HOST}:${port}/br`)).text()).toBe(
      "hello brotli",
    );
  });

  it("returns a null body for 204 and HEAD", async () => {
    const f = pinnedFetch({ lookupFn: toLoopback() });
    const noContent = await f(`http://${HOST}:${port}/no-content`);
    expect(noContent.status).toBe(204);
    expect(noContent.body).toBeNull();
    const head = await f(`http://${HOST}:${port}/echo`, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });

  it("returns non-2xx responses as-is", async () => {
    const res = await pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/missing`,
    );
    expect(res.status).toBe(404);
    expect(res.ok).toBe(false);
    expect(await res.text()).toBe("not found");
  });

  it("follows a 303 as a bodyless GET through the pinned transport", async () => {
    const res = await pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/redirect-303`,
      { method: "POST", body: "x", headers: { "content-type": "text/plain" } },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      method: string;
      body: string;
      headers: Record<string, string>;
    };
    expect(json.method).toBe("GET");
    expect(json.body).toBe("");
    expect(json.headers["content-type"]).toBeUndefined();
  });

  it("hands a 3xx back unfollowed with maxRedirects 0", async () => {
    const res = await pinnedFetch({ lookupFn: toLoopback(), maxRedirects: 0 })(
      `http://${HOST}:${port}/redirect-302`,
    );
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe(`http://${HOST}:${port}/echo`);
  });

  it("rejects with the signal's reason on a timeout before headers", async () => {
    const promise = pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/hang`,
      { signal: AbortSignal.timeout(50) },
    );
    const error = await promise.then(
      () => null,
      (error_: unknown) => error_,
    );
    expect((error as Error).name).toBe("TimeoutError");
  });

  it("errors the body stream when aborted mid-body", async () => {
    const controller = new AbortController();
    const res = await pinnedFetch({ lookupFn: toLoopback() })(
      `http://${HOST}:${port}/hang-body`,
      { signal: controller.signal },
    );
    expect(res.status).toBe(200);
    const text = res.text();
    controller.abort();
    await expect(text).rejects.toBeDefined();
  });

  it("rejects immediately for an already-aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    const before = seen.length;
    await expect(
      pinnedFetch({ lookupFn: toLoopback() })(`http://${HOST}:${port}/echo`, {
        signal: controller.signal,
      }),
    ).rejects.toBeDefined();
    expect(seen.length).toBe(before);
  });

  it("falls back to global fetch when an env egress proxy applies", async () => {
    const original = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response("via proxy");
    }) as unknown as typeof fetch;
    try {
      const f = createGuardedFetch({
        logger: mockLogger(),
        denyCidrs: TEST_DENY,
        lookupFn: toLoopback(),
        proxyEnv: { HTTPS_PROXY: "http://proxy.internal:3128" },
      });
      const res = await f(`https://${HOST}/x`);
      expect(await res.text()).toBe("via proxy");
      expect(calls).toEqual([`https://${HOST}/x`]);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("still refuses a denied host when an env egress proxy applies", async () => {
    const f = createGuardedFetch({
      logger: mockLogger(),
      denyCidrs: TEST_DENY,
      lookupFn: countingLookup([[{ address: "169.254.169.254", family: 4 }]]),
      proxyEnv: { HTTP_PROXY: "http://proxy.internal:3128" },
    });
    await expect(f(`http://${HOST}/x`)).rejects.toBeInstanceOf(
      GuardedFetchError,
    );
  });
});

describe("createPinnedLookup", () => {
  type Captured = { error: Error | null; result: unknown; family?: number };

  function run({
    lookup,
    options,
  }: {
    lookup: ReturnType<typeof createPinnedLookup>;
    options: { all?: boolean; family?: number };
  }): Captured {
    let captured: Captured = { error: null, result: undefined };
    lookup("anything.example", options, ((
      error: Error | null,
      result: unknown,
      family?: number,
    ) => {
      captured = { error, result, ...(family === undefined ? {} : { family }) };
    }) as Parameters<ReturnType<typeof createPinnedLookup>>[2]);
    return captured;
  }

  const addresses = [
    { address: "203.0.113.7", family: 4 as const },
    { address: "2001:db8::7", family: 6 as const },
  ];

  it("answers ANY hostname with only the pinned set (all: true)", () => {
    const lookup = createPinnedLookup({
      host: "svc.test",
      addresses,
      denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
    });
    const out = run({ lookup, options: { all: true } });
    expect(out.error).toBeNull();
    expect(out.result).toEqual(addresses);
  });

  it("honors the family hint and the single-address form", () => {
    const lookup = createPinnedLookup({
      host: "svc.test",
      addresses,
      denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
    });
    const v6 = run({ lookup, options: { family: 6 } });
    expect(v6.result).toBe("2001:db8::7");
    expect(v6.family).toBe(6);
  });

  it("fails with ENOTFOUND when no pinned address matches the family", () => {
    const lookup = createPinnedLookup({
      host: "svc.test",
      addresses: [addresses[0]!],
      denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
    });
    const out = run({ lookup, options: { family: 6 } });
    expect((out.error as NodeJS.ErrnoException).code).toBe("ENOTFOUND");
  });

  it("re-checks the denylist at connect time (defense in depth)", () => {
    const lookup = createPinnedLookup({
      host: "svc.test",
      addresses: [{ address: "169.254.169.254", family: 4 }],
      denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
    });
    const out = run({ lookup, options: { all: true } });
    expect(out.error?.name).toBe("SsrfBlockedError");
  });
});
