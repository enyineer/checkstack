import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import {
  createOAuthHandler,
  sanitizeOAuthReturnUrl,
  signOAuthState,
  verifyOAuthState,
} from "./oauth-handler";

const SECRET = "test-secret-that-is-long-enough-0123456789";
const DEFAULT = "/notification/settings";

describe("sanitizeOAuthReturnUrl", () => {
  it.each([
    ["/notification/settings", "/notification/settings"],
    ["/a/b?x=1#h", "/a/b?x=1#h"],
    ["/users/@me", "/users/@me"],
  ])("keeps same-site path %s", (input, expected) => {
    expect(sanitizeOAuthReturnUrl({ returnUrl: input, fallback: DEFAULT })).toBe(
      expected,
    );
  });

  it.each([
    undefined,
    "",
    "https://evil.example/",
    "//evil.example/x",
    "/\\evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "javascript:alert(1)",
    "evil.example",
    "@evil.example",
    "http:/evil.example",
  ])("falls back for %p", (input) => {
    expect(sanitizeOAuthReturnUrl({ returnUrl: input, fallback: DEFAULT })).toBe(
      DEFAULT,
    );
  });
});

describe("signOAuthState / verifyOAuthState", () => {
  const base = { purpose: "p1", defaultReturnUrl: DEFAULT, secret: SECRET };

  it("round-trips user and return URL", () => {
    const state = signOAuthState({ ...base, userId: "u1", returnUrl: "/x", now: 1000 });
    expect(verifyOAuthState({ ...base, state, now: 2000 })).toEqual({
      userId: "u1",
      returnUrl: "/x",
    });
  });

  it("embeds a sanitized return URL", () => {
    const state = signOAuthState({
      ...base,
      userId: "u1",
      returnUrl: "https://evil.example",
    });
    expect(verifyOAuthState({ ...base, state })?.returnUrl).toBe(DEFAULT);
  });

  it("every state is unique (nonce)", () => {
    const a = signOAuthState({ ...base, userId: "u1", returnUrl: "/x" });
    const b = signOAuthState({ ...base, userId: "u1", returnUrl: "/x" });
    expect(a).not.toBe(b);
  });

  it("rejects a tampered payload", () => {
    const state = signOAuthState({ ...base, userId: "u1", returnUrl: "/x" });
    const [, mac] = state.split(".");
    const forgedBody = Buffer.from(
      JSON.stringify({ v: 1, uid: "victim", ret: "/x", p: "p1", n: "x".repeat(22), exp: Date.now() + 60_000 }),
    ).toString("base64url");
    expect(verifyOAuthState({ ...base, state: `${forgedBody}.${mac}` })).toBeUndefined();
  });

  it("rejects the legacy unsigned base64 state", () => {
    const legacy = btoa(JSON.stringify({ userId: "victim", returnUrl: "/x" }));
    expect(verifyOAuthState({ ...base, state: legacy })).toBeUndefined();
  });

  it("rejects a state signed with another secret", () => {
    const state = signOAuthState({ ...base, secret: "other", userId: "u1", returnUrl: "/x" });
    expect(verifyOAuthState({ ...base, state })).toBeUndefined();
  });

  it("rejects an expired state", () => {
    const state = signOAuthState({ ...base, userId: "u1", returnUrl: "/x", now: 0, ttlMs: 1000 });
    expect(verifyOAuthState({ ...base, state, now: 1000 })).toBeUndefined();
  });

  it("rejects a state minted for another purpose", () => {
    const state = signOAuthState({ ...base, userId: "u1", returnUrl: "/x" });
    expect(verifyOAuthState({ ...base, purpose: "p2", state })).toBeUndefined();
  });
});

describe("createOAuthHandler callback", () => {
  const originalSecret = process.env.BETTER_AUTH_SECRET;
  const originalFetch = globalThis.fetch;
  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = SECRET;
    globalThis.fetch = mock(async () =>
      Response.json({ access_token: "at", user: { id: "ext-1" } }),
    ) as unknown as typeof fetch;
  });
  afterEach(() => {
    process.env.BETTER_AUTH_SECRET = originalSecret;
    globalThis.fetch = originalFetch;
  });

  function build(sessionUserId: string | undefined) {
    const onTokenReceived = mock(async () => {});
    const { handler } = createOAuthHandler({
      oauth: {
        clientId: "cid",
        clientSecret: "cs",
        scopes: ["a"],
        authorizationUrl: "https://provider.example/authorize",
        tokenUrl: "https://provider.example/token",
        extractExternalId: () => "ext-1",
      },
      qualifiedId: "test.strategy",
      baseUrl: "https://app.example",
      defaultReturnUrl: DEFAULT,
      onTokenReceived,
      onUnlink: async () => {},
      getUserIdFromRequest: async () => sessionUserId,
    });
    return { handler, onTokenReceived };
  }

  async function startFlow(returnUrl: string): Promise<string> {
    const { handler } = build("u1");
    const res = await handler(
      new Request(
        `https://app.example/oauth/test.strategy/auth?returnUrl=${encodeURIComponent(returnUrl)}`,
      ),
    );
    const location = new URL(res.headers.get("location")!);
    return location.searchParams.get("state")!;
  }

  it("stores tokens for the signed user and redirects to the sanitized return URL", async () => {
    const state = await startFlow("https://evil.example/steal");
    const { handler, onTokenReceived } = build("u1");
    const res = await handler(
      new Request(`https://app.example/oauth/test.strategy/callback?code=c&state=${state}`),
    );
    expect(onTokenReceived).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1" }),
    );
    expect(res.headers.get("location")).toContain(DEFAULT);
  });

  it("rejects a forged legacy state", async () => {
    const { handler, onTokenReceived } = build(undefined);
    const forged = btoa(JSON.stringify({ userId: "victim", returnUrl: "/" }));
    const res = await handler(
      new Request(`https://app.example/oauth/test.strategy/callback?code=c&state=${encodeURIComponent(forged)}`),
    );
    expect(res.status).toBe(400);
    expect(onTokenReceived).not.toHaveBeenCalled();
  });

  it("rejects when the session user differs from the state user", async () => {
    const state = await startFlow("/x");
    const { handler, onTokenReceived } = build("someone-else");
    const res = await handler(
      new Request(`https://app.example/oauth/test.strategy/callback?code=c&state=${state}`),
    );
    expect(res.status).toBe(403);
    expect(onTokenReceived).not.toHaveBeenCalled();
  });
});
