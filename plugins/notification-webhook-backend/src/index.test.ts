import { describe, it, expect, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { createWebhookStrategy } from "./index";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "./signing";

function makeLogger(): Logger {
  return {
    info: mock(() => {}),
    error: mock(() => {}),
    warn: mock(() => {}),
    debug: mock(() => {}),
  };
}

type WebhookSendContext = Parameters<
  ReturnType<typeof createWebhookStrategy>["send"]
>[0];

function makeContext({
  url,
  signingSecret,
}: {
  url: string;
  signingSecret?: string;
}): WebhookSendContext {
  return {
    user: { userId: "u1" },
    contact: url,
    notification: {
      title: "Alert",
      body: "body",
      importance: "info",
      type: "test",
    },
    strategyConfig: { timeoutSeconds: 10 },
    userConfig: { url, ...(signingSecret ? { signingSecret } : {}) },
    layoutConfig: undefined,
    logger: makeLogger(),
  };
}

/** A `fetch` stub that records every call and answers with `respond`. */
function recordingFetch({
  respond,
}: {
  respond: () => Response;
}) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return respond();
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

describe("Webhook strategy egress", () => {
  it("rejects a URL that resolves to a blocked host before dispatch", async () => {
    const { calls, fetchImpl } = recordingFetch({
      respond: () => new Response(null, { status: 204 }),
    });
    const strategy = createWebhookStrategy({ egress: { fetchImpl } });
    const result = await strategy.send(
      makeContext({ url: "http://169.254.169.254/latest/meta-data" }),
    );
    expect(result.success).toBe(false);
    expect(result.error).toContain("private/internal/reserved");
    expect(calls).toHaveLength(0);
  });

  it("delivers the signed JSON envelope through the guarded egress", async () => {
    const { calls, fetchImpl } = recordingFetch({
      respond: () => new Response(null, { status: 204 }),
    });
    const strategy = createWebhookStrategy({
      egress: {
        lookupFn: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchImpl,
      },
    });
    const result = await strategy.send(
      makeContext({ url: "https://hooks.example.com/in", signingSecret: "s" }),
    );
    expect(result.success).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://hooks.example.com/in");
    expect(calls[0]?.init?.method).toBe("POST");
    const headers = new Headers(calls[0]?.init?.headers);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("user-agent")).toBe("Checkstack-Webhook/1.0");
    expect(headers.get(SIGNATURE_HEADER)).toStartWith("sha256=");
    expect(headers.get(TIMESTAMP_HEADER)).toBeTruthy();
    const body = JSON.parse(String(calls[0]?.init?.body)) as {
      title?: string;
    };
    expect(body.title).toBe("Alert");
  });

  it("fails a 3xx closed without following it", async () => {
    const { calls, fetchImpl } = recordingFetch({
      respond: () =>
        new Response(null, {
          status: 302,
          headers: { Location: "http://169.254.169.254/latest/meta-data" },
        }),
    });
    const strategy = createWebhookStrategy({ egress: { fetchImpl } });
    const result = await strategy.send(
      makeContext({ url: "https://93.184.216.34/hook" }),
    );
    expect(result.success).toBe(false);
    expect(result.error).toStartWith("Failed to send Webhook notification:");
    expect(result.error).toContain("redirect");
    expect(calls).toHaveLength(1);
  });

  it("never delivers when the host rebinds to an internal address after the pre-flight", async () => {
    const { calls, fetchImpl } = recordingFetch({
      respond: () => new Response(null, { status: 204 }),
    });
    let lookups = 0;
    const strategy = createWebhookStrategy({
      egress: {
        lookupFn: async () => {
          lookups++;
          const address = lookups === 1 ? "93.184.216.34" : "127.0.0.1";
          return [{ address, family: 4 }];
        },
        fetchImpl,
      },
    });
    const result = await strategy.send(
      makeContext({ url: "https://rebind.example/hook" }),
    );
    expect(result.success).toBe(false);
    expect(lookups).toBe(2);
    expect(calls).toHaveLength(0);
  });
});
