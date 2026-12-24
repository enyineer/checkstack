import { describe, expect, it } from "bun:test";
import {
  confirmLinkCodeErrorText,
  linkCodePanelView,
  linkWaitingPage,
  normalizeTypedCode,
  PENDING_LINK_POLL_MS,
  pendingLinkPollInterval,
  notMeOutcomeText,
  sendLinkCodeErrorText,
} from "./link-by-code.logic";
import { authErrorChrome, describeAuthError } from "./sign-in-methods.logic";

describe("notMeOutcomeText", () => {
  it("words each outcome", () => {
    expect(notMeOutcomeText({ outcome: "denied" }).text).toContain("Blocked");
    expect(notMeOutcomeText({ outcome: "already-denied" }).text).toContain("already denied");
    expect(notMeOutcomeText({ outcome: "not-pending" }).text).toContain("already approved");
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

const waitingPending = {
  status: "pending" as const,
  providerName: "SAML SSO",
  assertedIdentity: '"jdoe"',
  channels: [],
  codeSent: null,
};

describe("pendingLinkPollInterval", () => {
  it("polls only while the sign-in is still waiting", () => {
    expect(pendingLinkPollInterval({ pending: waitingPending })).toBe(
      PENDING_LINK_POLL_MS,
    );
    expect(pendingLinkPollInterval({ pending: undefined })).toBe(false);
    expect(pendingLinkPollInterval({ pending: { status: "none" } })).toBe(false);
    expect(
      pendingLinkPollInterval({ pending: { status: "none", denied: true } }),
    ).toBe(false);
  });
});

describe("linkWaitingPage", () => {
  const waitingView = describeAuthError({ error: "link_request_pending" });
  const waitingChrome = authErrorChrome({ view: waitingView });

  it("replaces the waiting state once the request was denied", () => {
    const { view, chrome } = linkWaitingPage({
      view: waitingView,
      chrome: waitingChrome,
      pending: { status: "none", denied: true },
    });
    expect(view.title).toBe("Sign-in declined");
    expect(view.message).toContain("start again from the sign-in page");
    // No code panel, no "connect" hint: the only way on is to start over.
    expect(view.linkPending).toBe(false);
    expect(view.suggestConnect).toBe(false);
    expect(chrome.heading).toBe("Sign-in declined");
    expect(chrome.alertTone).toBe("danger");
  });

  it("keeps waiting while pending, loading or without a denial", () => {
    for (const pending of [
      waitingPending,
      undefined,
      { status: "none" as const },
      { status: "none" as const, denied: false },
    ]) {
      expect(
        linkWaitingPage({ view: waitingView, chrome: waitingChrome, pending }),
      ).toEqual({ view: waitingView, chrome: waitingChrome });
    }
  });

  it("leaves other auth errors alone", () => {
    const other = describeAuthError({ error: "access_denied" });
    const otherChrome = authErrorChrome({ view: other });
    expect(
      linkWaitingPage({
        view: other,
        chrome: otherChrome,
        pending: { status: "none", denied: true },
      }),
    ).toEqual({ view: other, chrome: otherChrome });
  });
});
