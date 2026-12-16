import { afterEach, describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { webexStrategy } from "./index";

const logger: Logger = {
  info: mock(() => {}),
  error: mock(() => {}),
  warn: mock(() => {}),
  debug: mock(() => {}),
};

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const sendWith = ({ response }: { response: Response }) => {
  globalThis.fetch = (async () => response) as unknown as typeof fetch;
  return webexStrategy.send({
    user: { userId: "u1" },
    contact: "person",
    notification: { title: "t", importance: "info", type: "n" },
    strategyConfig: { botToken: "bot" },
    userConfig: { personId: "person" },
    layoutConfig: undefined,
    logger,
  });
};

describe("Webex 429 mapping", () => {
  it("returns the Retry-After seconds as retryAfterMs", async () => {
    const result = await sendWith({ response: new Response("slow", { status: 429, headers: { "Retry-After": "12" } }) });
    expect(result).toMatchObject({ success: false, retryAfterMs: 12_000 });
  });

  it("accepts an HTTP-date Retry-After", async () => {
    const date = new Date(Date.now() + 45_000).toUTCString();
    const result = await sendWith({ response: new Response("slow", { status: 429, headers: { "Retry-After": date } }) });
    expect(result.retryAfterMs).toBeGreaterThanOrEqual(43_000);
    expect(result.retryAfterMs).toBeLessThanOrEqual(46_000);
  });

  it("falls back to 60s with no hint, and a 404 carries none", async () => {
    expect((await sendWith({ response: new Response("", { status: 429 }) })).retryAfterMs).toBe(60_000);
    expect((await sendWith({ response: new Response("", { status: 404 }) })).retryAfterMs).toBeUndefined();
  });
});
