import { createWebhookFetch, postJson, validateWebhookUrl } from "@checkstack/notification-backend-api";
import { describe, it, expect, mock, setDefaultTimeout } from "bun:test";
import { DEFAULT_EGRESS_DENY_CIDRS } from "@checkstack/backend-api";
import { type Logger } from "@checkstack/common";

// These spin real local HTTP servers per test; see post-json.test.ts.
setDefaultTimeout(30_000);

function makeLogger(): Logger {
  return {
    info: mock(() => {}),
    error: mock(() => {}),
    warn: mock(() => {}),
    debug: mock(() => {}),
  };
}

/** A lookup stub that answers each successive call with the next address. */
function sequenceLookup({ addresses }: { addresses: string[] }) {
  let call = 0;
  const lookupFn = mock(async () => {
    const address = addresses[Math.min(call, addresses.length - 1)] ?? "";
    call++;
    return [{ address, family: 4 }];
  });
  return lookupFn;
}

/** Start a local receiver that records every request it sees. */
function startReceiver({
  handler,
}: {
  handler?: (req: Request) => Response;
}) {
  const hits: Array<{ path: string; host: string | null; body: string }> = [];
  const server = Bun.serve({
    port: 0,
    async fetch(req): Promise<Response> {
      const url = new URL(req.url);
      hits.push({
        path: url.pathname,
        host: req.headers.get("host"),
        body: await req.text(),
      });
      return handler ? handler(req) : new Response(null, { status: 204 });
    },
  });
  return { server, hits };
}

describe("createWebhookFetch", () => {
  it("delivers to the validated address with the original Host header", async () => {
    const { server, hits } = startReceiver({});
    try {
      // Loopback is denied by WEBHOOK_EGRESS_DENY_CIDRS; the test-only
      // denyCidrs override lets the pinned transport reach the local receiver.
      const fetchImpl = createWebhookFetch({
        logger: makeLogger(),
        lookupFn: sequenceLookup({ addresses: ["127.0.0.1"] }),
        denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
      });
      const result = await postJson({
        url: `http://receiver.example:${server.port}/hook`,
        body: { hello: "world" },
        headers: { "X-Extra": "1" },
        serviceName: "Webhook",
        logger: makeLogger(),
        fetchImpl,
      });
      expect(result.ok).toBe(true);
      expect(hits).toHaveLength(1);
      expect(hits[0]?.path).toBe("/hook");
      expect(hits[0]?.host).toBe(`receiver.example:${server.port}`);
      expect(JSON.parse(hits[0]?.body ?? "{}")).toEqual({ hello: "world" });
    } finally {
      server.stop(true);
    }
  });

  it("fails a 3xx closed without following it", async () => {
    const { server, hits } = startReceiver({
      handler: (req) => {
        const url = new URL(req.url);
        if (url.pathname === "/target") {
          return new Response("ok", { status: 200 });
        }
        return new Response(null, {
          status: 302,
          headers: { Location: `${url.origin}/target` },
        });
      },
    });
    try {
      const fetchImpl = createWebhookFetch({
        logger: makeLogger(),
        lookupFn: sequenceLookup({ addresses: ["127.0.0.1"] }),
        denyCidrs: DEFAULT_EGRESS_DENY_CIDRS,
      });
      const result = await postJson({
        url: `http://receiver.example:${server.port}/hook`,
        body: {},
        serviceName: "Webhook",
        logger: makeLogger(),
        fetchImpl,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toStartWith("Failed to send Webhook notification:");
        expect(result.error).toContain("redirect");
      }
      expect(hits.map((h) => h.path)).toEqual(["/hook"]);
    } finally {
      server.stop(true);
    }
  });

  it("fails a 3xx without a Location header too", async () => {
    const fetchImpl = createWebhookFetch({
      logger: makeLogger(),
      fetchImpl: (async () =>
        new Response(null, { status: 307 })) as unknown as typeof fetch,
    });
    await expect(
      fetchImpl("https://93.184.216.34/hook", { method: "POST" }),
    ).rejects.toThrow(/redirect/);
  });

  it("never connects to a rebound internal address", async () => {
    // The receiver listens on loopback. A rebinding name answers a public IP to
    // the pre-flight and loopback to the delivery lookup: the delivery must be
    // refused before any socket is opened.
    const { server, hits } = startReceiver({});
    try {
      const lookupFn = sequenceLookup({
        addresses: ["93.184.216.34", "127.0.0.1"],
      });
      const url = `http://rebind.example:${server.port}/hook`;
      const validation = await validateWebhookUrl({ url, lookupFn });
      expect(validation.ok).toBe(true);

      const result = await postJson({
        url,
        body: {},
        serviceName: "Webhook",
        logger: makeLogger(),
        fetchImpl: createWebhookFetch({ logger: makeLogger(), lookupFn }),
      });
      expect(result.ok).toBe(false);
      expect(hits).toHaveLength(0);
      expect(lookupFn).toHaveBeenCalledTimes(2);
    } finally {
      server.stop(true);
    }
  });

  it("never connects when the second answer is the metadata endpoint", async () => {
    let called = false;
    const lookupFn = sequenceLookup({
      addresses: ["93.184.216.34", "169.254.169.254"],
    });
    const url = "https://rebind.example/hook";
    expect((await validateWebhookUrl({ url, lookupFn })).ok).toBe(true);
    const fetchImpl = createWebhookFetch({
      logger: makeLogger(),
      lookupFn,
      fetchImpl: (async () => {
        called = true;
        return new Response(null, { status: 204 });
      }) as unknown as typeof fetch,
    });
    await expect(fetchImpl(url, { method: "POST" })).rejects.toThrow(
      /169\.254\.169\.254|refusing/,
    );
    expect(called).toBe(false);
  });

  it("refuses a loopback literal by default", async () => {
    const fetchImpl = createWebhookFetch({ logger: makeLogger() });
    await expect(
      fetchImpl("http://127.0.0.1:1/hook", { method: "POST" }),
    ).rejects.toThrow(/refusing/);
  });
});
