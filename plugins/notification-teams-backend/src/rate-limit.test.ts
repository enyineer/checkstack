import { afterEach, describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/backend-api";
import { teamsStrategy } from "./index";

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

/** Graph: the chat is created, then the message POST answers `message`. */
function stubGraph({ message }: { message: Response }) {
  globalThis.fetch = (async (url: RequestInfo | URL) =>
    String(url).endsWith("/chats")
      ? new Response(JSON.stringify({ id: "19:chat" }), { status: 201 })
      : message) as unknown as typeof fetch;
}

const send = () =>
  teamsStrategy.send({
    user: { userId: "u1" },
    contact: "",
    notification: { title: "t", importance: "info", type: "n" },
    strategyConfig: { clientId: "c", clientSecret: "s", tenantId: "t" } as never,
    userConfig: undefined,
    layoutConfig: undefined,
    logger,
    accessToken: "token",
    externalId: "00000000-0000-0000-0000-0000000000aa",
  } as never);

describe("Teams 429 mapping", () => {
  it("returns Graph's Retry-After seconds as retryAfterMs", async () => {
    stubGraph({ message: new Response("{}", { status: 429, headers: { "Retry-After": "10" } }) });
    expect(await send()).toMatchObject({ success: false, retryAfterMs: 10_000 });
  });

  it("falls back to 60s when Graph sends no hint", async () => {
    stubGraph({ message: new Response("{}", { status: 429 }) });
    expect((await send()).retryAfterMs).toBe(60_000);
  });

  it("a 403 carries no retryAfterMs", async () => {
    stubGraph({ message: new Response("{}", { status: 403 }) });
    expect((await send()).retryAfterMs).toBeUndefined();
  });
});
