import { afterEach, describe, expect, it, mock } from "bun:test";
import type { Logger } from "@checkstack/common";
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

/** Sign-in and chat work, then the message POST answers `message`. */
function stubTeams({ message }: { message: Response }) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/oauth2/")) return Response.json({ access_token: "token" });
    return url.endsWith("/conversations") ? Response.json({ id: "a:chat" }, { status: 201 }) : message;
  }) as unknown as typeof fetch;
}

const send = () =>
  teamsStrategy.send({
    user: { userId: "u1" },
    contact: "00000000-0000-0000-0000-0000000000aa",
    notification: { title: "t", importance: "info", type: "n" },
    strategyConfig: { clientId: "c", clientSecret: "s", tenantId: "t" },
    userConfig: undefined,
    layoutConfig: undefined,
    logger,
  });

describe("Teams 429 mapping", () => {
  it("returns the Retry-After seconds as retryAfterMs", async () => {
    stubTeams({ message: new Response("{}", { status: 429, headers: { "Retry-After": "10" } }) });
    expect(await send()).toMatchObject({ ok: false, retryAfterMs: 10_000 });
  });

  it("falls back to 60s without a hint", async () => {
    stubTeams({ message: new Response("{}", { status: 429 }) });
    expect((await send()).retryAfterMs).toBe(60_000);
  });

  it("a 403 carries no retryAfterMs", async () => {
    stubTeams({ message: new Response("{}", { status: 403 }) });
    expect((await send()).retryAfterMs).toBeUndefined();
  });
});
