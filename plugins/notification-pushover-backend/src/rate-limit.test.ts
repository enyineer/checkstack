import { afterEach, describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { pushoverStrategy } from "./index";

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
  return pushoverStrategy.send({
    user: { userId: "u1" },
    contact: "user-key",
    notification: { title: "t", importance: "info", type: "n" },
    strategyConfig: { apiToken: "app" },
    userConfig: { userKey: "user-key" },
    layoutConfig: undefined,
    logger,
  });
};

describe("Pushover 429 mapping", () => {
  it("uses the default 60s when Pushover sends no hint (monthly limit)", async () => {
    const body = JSON.stringify({ errors: ["over its monthly limit"], status: 0 });
    expect(await sendWith({ response: new Response(body, { status: 429 }) })).toMatchObject({
      success: false,
      retryAfterMs: 60_000,
    });
  });

  it("honors a Retry-After header when present", async () => {
    const result = await sendWith({ response: new Response("{}", { status: 429, headers: { "Retry-After": "20" } }) });
    expect(result.retryAfterMs).toBe(20_000);
  });

  it("a 400 carries no retryAfterMs", async () => {
    expect((await sendWith({ response: new Response("{}", { status: 400 }) })).retryAfterMs).toBeUndefined();
  });
});
