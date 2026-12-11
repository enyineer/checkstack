import { describe, expect, it } from "bun:test";
import {
  confirmLinkCodeErrorText,
  linkCodePanelView,
  normalizeTypedCode,
  notMeOutcomeText,
  sendLinkCodeErrorText,
} from "./link-by-code.logic";

describe("notMeOutcomeText", () => {
  it("words each outcome", () => {
    expect(notMeOutcomeText({ outcome: "denied" })).toContain("Blocked");
    expect(notMeOutcomeText({ outcome: "already-denied" })).toContain("already denied");
    expect(notMeOutcomeText({ outcome: "not-pending" })).toContain("already approved");
  });
});

const email = { id: "email:smtp", kind: "email" as const, label: "Email to j•••@acme.com" };
const chat = { id: "chat:telegram", kind: "chat" as const, label: "Telegram" };

describe("linkCodePanelView", () => {
  it("shows nothing without a pending sign-in in this browser", () => {
    expect(linkCodePanelView({ pending: undefined })).toEqual({ kind: "none" });
    expect(linkCodePanelView({ pending: { status: "none" } })).toEqual({
      kind: "none",
    });
  });

  it("falls back to administrator approval without a confirmed channel", () => {
    expect(
      linkCodePanelView({
        pending: {
          status: "pending",
          providerName: "SAML SSO",
          assertedIdentity: '"jdoe"',
          channels: [],
          codeSent: null,
        },
      }),
    ).toEqual({
      kind: "admin-only",
      providerName: "SAML SSO",
      assertedIdentity: '"jdoe"',
    });
  });

  it("offers the confirmed channels and marks the one a code went to", () => {
    const view = linkCodePanelView({
      pending: {
        status: "pending",
        providerName: "LDAP",
        assertedIdentity: '"jdoe"',
        channels: [email, chat],
        codeSent: { channelId: "chat:telegram", expiresAt: new Date() },
      },
    });
    expect(view.kind).toBe("offer");
    if (view.kind !== "offer") throw new Error("unreachable");
    expect(view.channels).toEqual([email, chat]);
    expect(view.codeSentTo).toEqual(chat);
  });
});

describe("error texts", () => {
  it("words every send failure", () => {
    expect(
      sendLinkCodeErrorText({ result: { ok: false, reason: "rate-limited", retryAfterMs: 61_000 } }),
    ).toContain("2 minutes");
    expect(
      sendLinkCodeErrorText({ result: { ok: false, reason: "rate-limited", retryAfterMs: 1000 } }),
    ).toContain("1 minute.");
    for (const reason of ["no-pending-link", "unknown-channel", "delivery-failed"] as const) {
      expect(sendLinkCodeErrorText({ result: { ok: false, reason } }).length).toBeGreaterThan(10);
    }
  });

  it("words every confirm failure", () => {
    expect(
      confirmLinkCodeErrorText({ result: { ok: false, reason: "wrong", attemptsLeft: 1 } }),
    ).toBe("That code is not correct. 1 attempt left.");
    expect(confirmLinkCodeErrorText({ result: { ok: false, reason: "expired" } })).toContain(
      "expired",
    );
    expect(confirmLinkCodeErrorText({ result: { ok: false, reason: "locked" } })).toContain(
      "Too many wrong codes",
    );
    for (const reason of ["no-code", "no-pending-link", "identity-owned-by-other-user"] as const) {
      expect(confirmLinkCodeErrorText({ result: { ok: false, reason } }).length).toBeGreaterThan(10);
    }
  });
});

describe("normalizeTypedCode", () => {
  it("keeps up to six digits", () => {
    expect(normalizeTypedCode({ value: "482 913" })).toBe("482913");
    expect(normalizeTypedCode({ value: "48-29-13-99" })).toBe("482913");
    expect(normalizeTypedCode({ value: "abc" })).toBe("");
  });
});
