import { describe, expect, it } from "bun:test";
import {
  afterConfirmCode,
  afterStartCode,
  emailNotice,
  identityView,
  readIdentityReturn,
  sourceLabel,
  stripIdentityReturn,
} from "./channelIdentity.logic";

const NOW = new Date("2026-06-01T10:00:00Z");

describe("identityView", () => {
  it("maps statuses, hiding a snoozed suggestion until the snooze ends", () => {
    expect(identityView({ identity: { status: "active" } })).toBe("connected");
    expect(identityView({ identity: { status: "paused" } })).toBe("paused");
    expect(identityView({ identity: { status: "none" } })).toBe("connect");
    expect(identityView({ identity: { status: "suggested" }, now: NOW })).toBe("suggested");
    expect(
      identityView({ identity: { status: "suggested", snoozedUntil: new Date("2026-06-02T00:00:00Z") }, now: NOW }),
    ).toBe("snoozed");
    expect(
      identityView({ identity: { status: "suggested", snoozedUntil: new Date("2026-05-01T00:00:00Z") }, now: NOW }),
    ).toBe("suggested");
  });
});

describe("emailNotice", () => {
  it("explains an unverified or placeholder email, and is silent otherwise", () => {
    expect(emailNotice({ emailVerified: false, emailIsPlaceholder: false })).toBe(
      "Email not verified: sign in once with your company login, or ask an admin.",
    );
    expect(emailNotice({ emailVerified: true, emailIsPlaceholder: true })).toContain("no real email address");
    expect(emailNotice({ emailVerified: true, emailIsPlaceholder: false })).toBeUndefined();
  });
});

describe("codes", () => {
  it("moves to code entry after a sent code and explains every refusal", () => {
    expect(
      afterStartCode({
        result: { status: "sent", challengeId: "c1", sentTo: "user:default/ann", expiresAt: NOW },
        channel: "Backstage",
      }),
    ).toEqual({ kind: "enter-code", challengeId: "c1", sentTo: "user:default/ann" });
    expect(afterStartCode({ result: { status: "rate-limited", retryAfterMs: 61_000 }, channel: "Backstage" })).toEqual({
      kind: "error",
      message: "Too many codes were requested. Try again in 2 minutes.",
    });
    expect(
      afterStartCode({ result: { status: "not-found", message: "user:default/x does not exist in Backstage." }, channel: "Backstage" }),
    ).toEqual({ kind: "error", message: "user:default/x does not exist in Backstage." });
  });

  it("lets a wrong code be retried and restarts expired, locked and foreign codes", () => {
    expect(afterConfirmCode({ result: { status: "connected", address: "user:default/ann" } })).toEqual({
      kind: "connected",
      message: "Connected as user:default/ann.",
    });
    expect(afterConfirmCode({ result: { status: "wrong-code", attemptsLeft: 1 } })).toEqual({
      kind: "retry",
      message: "That code is not right. 1 attempt left.",
    });
    for (const status of ["expired", "locked", "taken", "other-user", "not-found"] as const) {
      expect(afterConfirmCode({ result: { status } }).kind).toBe("restart");
    }
  });
});

describe("sign-in return", () => {
  it("reads and strips the parameters the callback adds", () => {
    expect(readIdentityReturn({ search: "?identityConnected=b.b&identityAddress=user%3Adefault%2Fann" })).toEqual({
      kind: "connected",
      strategyId: "b.b",
      address: "user:default/ann",
    });
    expect(readIdentityReturn({ search: "?identityTest=passed&identityAddress=x" })).toEqual({
      kind: "test-passed",
      address: "x",
    });
    expect(readIdentityReturn({ search: "?identityTest=failed&identityError=nope" })).toEqual({
      kind: "error",
      message: "nope",
    });
    expect(readIdentityReturn({ search: "?tab=1" })).toBeUndefined();
    expect(stripIdentityReturn({ search: "?tab=1&identityError=nope" })).toBe("?tab=1");
    expect(stripIdentityReturn({ search: "?identityConnected=x" })).toBe("");
  });

  it("reads why an account was not connected", () => {
    expect(readIdentityReturn({ search: "?error=Start%20again." })).toEqual({
      kind: "error",
      message: "Start again.",
    });
    expect(stripIdentityReturn({ search: "?error=nope&tab=1" })).toBe("?tab=1");
  });

  it("names how an identity was proven", () => {
    expect(sourceLabel({ source: "login", channel: "Backstage" })).toBe("signed in with Backstage");
    expect(sourceLabel({ source: "legacy", channel: "Backstage" })).toBe("kept from your previous settings");
  });
});
