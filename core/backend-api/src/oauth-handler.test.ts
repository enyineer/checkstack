import { describe, expect, it } from "bun:test";
import {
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
