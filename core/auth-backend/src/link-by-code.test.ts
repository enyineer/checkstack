import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import {
  LINK_FLOW_COOKIE,
  describeAssertedIdentity,
} from "@checkstack/auth-common";
import {
  clearLinkFlowCookieHeader,
  isSecureBaseUrl,
  linkFlowCookieHeader,
  linkPendingLocation,
  linkPendingResponse,
  readLinkFlowToken,
  type LinkCodeChannelListing,
} from "@checkstack/auth-backend-api";
import {
  bootstrapSafeChannels,
  buildLinkCodeMessage,
  decideOwnerApproval,
  linkFlowState,
  mapLinkCodeConfirm,
  verifiedEmailOf,
} from "./link-by-code";
import {
  createLinkCodeChannelRegistry,
  maskEmail,
  offerableChannels,
} from "./link-code-channels";
import { linkPendingRedirect } from "./social-account-linking";

const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789_-AB";

describe("verifiedEmailOf (only a proven, real address is a channel)", () => {
  it("offers a verified address", () => {
    expect(verifiedEmailOf({ email: "jane@acme.com", emailVerified: true })).toBe(
      "jane@acme.com",
    );
  });
  it("never offers an unverified address", () => {
    expect(verifiedEmailOf({ email: "jane@acme.com", emailVerified: false })).toBeUndefined();
  });
  it("never offers a directory placeholder, even if flagged verified", () => {
    expect(verifiedEmailOf({ email: "jdoe@ldap.local", emailVerified: true })).toBeUndefined();
  });
});

describe("link-flow cookie", () => {
  it("is HttpOnly, scoped to the auth API and Secure on https", () => {
    const header = linkFlowCookieHeader({ token: TOKEN, secure: true });
    expect(header).toStartWith(`${LINK_FLOW_COOKIE}=${TOKEN}`);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("Path=/api/auth");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain("Max-Age=1800");
    expect(header).toContain("Secure");
    expect(linkFlowCookieHeader({ token: TOKEN, secure: false })).not.toContain("Secure");
    expect(clearLinkFlowCookieHeader({ secure: true })).toContain("Max-Age=0");
  });

  it("reads the token back from a Cookie header and ignores anything else", () => {
    expect(
      readLinkFlowToken({ cookieHeader: `a=1; ${LINK_FLOW_COOKIE}=${TOKEN}; b=2` }),
    ).toBe(TOKEN);
    expect(readLinkFlowToken({ cookieHeader: "a=1" })).toBeUndefined();
    expect(readLinkFlowToken({ cookieHeader: undefined })).toBeUndefined();
    expect(readLinkFlowToken({ cookieHeader: `${LINK_FLOW_COOKIE}=` })).toBeUndefined();
    expect(
      readLinkFlowToken({ cookieHeader: `${LINK_FLOW_COOKIE}=bad value;'` }),
    ).toBeUndefined();
  });

  it("detects https base URLs", () => {
    expect(isSecureBaseUrl({ baseUrl: "https://x" })).toBe(true);
    expect(isSecureBaseUrl({ baseUrl: "http://x" })).toBe(false);
    expect(isSecureBaseUrl({ baseUrl: undefined })).toBe(false);
  });
});

describe("waiting-page redirects carry the flow cookie, never the token in the URL", () => {
  it("strategy response (SAML, LDAP)", () => {
    const res = linkPendingResponse({
      linkFlowToken: TOKEN,
      baseUrl: "https://cs.example",
    });
    expect(res.status).toBe(302);
    const location = res.headers.get("location") ?? "";
    expect(location).toBe("https://cs.example/auth/error?error=link_request_pending");
    expect(location).not.toContain(TOKEN);
    expect(res.headers.getSetCookie()[0]).toContain(`${LINK_FLOW_COOKIE}=${TOKEN}`);
  });

  it("better-auth OAuth callback (GitHub): a FOUND APIError without a body code", () => {
    const error = linkPendingRedirect({ token: TOKEN, baseUrl: "https://cs.example" });
    expect(error.statusCode).toBe(302);
    // A body `code` would make the callback re-map it and drop our headers.
    expect(error.body?.code).toBeUndefined();
    const headers = new Headers(error.headers);
    expect(headers.get("location")).toBe(
      linkPendingLocation({ baseUrl: "https://cs.example" }),
    );
    expect(headers.getSetCookie()[0]).toContain(`${LINK_FLOW_COOKIE}=${TOKEN}`);
  });
});

describe("buildLinkCodeMessage", () => {
  const message = buildLinkCodeMessage({
    providerName: "SAML SSO",
    assertedIdentity: describeAssertedIdentity({
      accountId: "jdoe",
      assertedName: "Jane Doe",
      assertedEmail: "jane@acme.com",
    }),
    code: "482913",
    ttlMs: 600_000,
    notMeUrl: "https://cs.example/auth/link-requests/r1/not-me",
  });

  it("names the requester precisely", () => {
    expect(message.body).toContain(
      'Someone signing in with SAML SSO as "jdoe" (Jane Doe, jane@acme.com) wants to connect to your Checkstack account.',
    );
  });
  it("carries the code, its lifetime and a do-not-share warning", () => {
    expect(message.body).toContain("482 913");
    expect(message.body).toContain("10 minutes");
    expect(message.body).toContain("Do not share this code");
  });
  it('offers "This wasn\'t me"', () => {
    expect(message.action).toEqual({
      label: "This wasn't me",
      url: "https://cs.example/auth/link-requests/r1/not-me",
    });
  });
});

describe("describeAssertedIdentity", () => {
  it("drops duplicates and empty parts", () => {
    expect(
      describeAssertedIdentity({
        accountId: "jane@acme.com",
        assertedName: null,
        assertedEmail: "jane@acme.com",
      }),
    ).toBe('"jane@acme.com"');
  });
});

describe("mapLinkCodeConfirm", () => {
  it("accepts only a code for THIS request", () => {
    expect(
      mapLinkCodeConfirm({
        result: { ok: true, subject: "r1", context: {} },
        requestId: "r1",
      }),
    ).toEqual({ ok: true });
    expect(
      mapLinkCodeConfirm({
        result: { ok: true, subject: "r2", context: {} },
        requestId: "r1",
      }),
    ).toEqual({ ok: false, reason: "no-code" });
  });
  it("maps every failure", () => {
    expect(
      mapLinkCodeConfirm({ result: { ok: false, reason: "wrong", attemptsLeft: 2 }, requestId: "r" }),
    ).toEqual({ ok: false, reason: "wrong", attemptsLeft: 2 });
    for (const reason of ["expired", "locked"] as const) {
      expect(mapLinkCodeConfirm({ result: { ok: false, reason }, requestId: "r" })).toEqual({
        ok: false,
        reason,
      });
    }
    for (const reason of ["not-found", "not-yours"] as const) {
      expect(mapLinkCodeConfirm({ result: { ok: false, reason }, requestId: "r" })).toEqual({
        ok: false,
        reason: "no-code",
      });
    }
  });
});

describe("decideOwnerApproval", () => {
  const now = new Date("2026-01-01T00:00:00Z");
  const later = new Date("2026-01-02T00:00:00Z");
  const base = { status: "pending", expiresAt: later, targetUserId: "u1", now };
  it("links a pending identity nobody owns", () => {
    expect(decideOwnerApproval({ ...base, accountOwnerUserId: undefined })).toBe("link");
  });
  it("never moves an identity owned by someone else", () => {
    expect(decideOwnerApproval({ ...base, accountOwnerUserId: "u2" })).toBe(
      "identity-owned-by-other-user",
    );
  });
  it("is idempotent for the same owner", () => {
    expect(decideOwnerApproval({ ...base, accountOwnerUserId: "u1" })).toBe("already-linked");
  });
  it("refuses decided or expired requests", () => {
    expect(decideOwnerApproval({ ...base, status: "denied", accountOwnerUserId: undefined })).toBe(
      "not-pending",
    );
    expect(
      decideOwnerApproval({ ...base, expiresAt: now, accountOwnerUserId: undefined }),
    ).toBe("not-pending");
  });
});

describe("confirmed channels", () => {
  const email: LinkCodeChannelListing = {
    id: "email:smtp",
    kind: "email",
    label: "Email (SMTP)",
    requiresVerifiedEmail: true,
  };
  const chat: LinkCodeChannelListing = {
    id: "chat:tg",
    kind: "chat",
    label: "Telegram",
  };
  const offeredChat = { id: "chat:tg", kind: "chat", label: "Telegram", requiresVerifiedEmail: false };

  it("drops a channel that needs a verified address without one and masks it otherwise", () => {
    expect(offerableChannels({ channels: [email, chat], verifiedEmail: undefined })).toEqual([
      offeredChat,
    ]);
    expect(
      offerableChannels({ channels: [email, chat, chat], verifiedEmail: "jane@acme.com" }),
    ).toEqual([
      {
        id: email.id,
        kind: "email",
        requiresVerifiedEmail: true,
        label: "Email to j•••@acme.com",
      },
      offeredChat,
    ]);
  });

  it("decides on the declared trust flag, never on the channel kind", () => {
    const odd: LinkCodeChannelListing = {
      id: "x:1",
      kind: "email",
      label: "Looks like email, proves nothing",
    };
    expect(
      offerableChannels({ channels: [odd], verifiedEmail: undefined }).map((c) => c.id),
    ).toEqual(["x:1"]);
    const trusted: LinkCodeChannelListing = {
      id: "x:2",
      kind: "push",
      label: "Push",
      requiresVerifiedEmail: true,
    };
    expect(offerableChannels({ channels: [trusted], verifiedEmail: undefined })).toEqual([]);
  });

  it("masks addresses", () => {
    expect(maskEmail({ email: "jane.doe@acme.com" })).toBe("j•••@acme.com");
    expect(maskEmail({ email: "nope" })).toBe("•••");
  });

  it("delivers only to a channel that is offerable right now", async () => {
    const delivered: string[] = [];
    const registry = createLinkCodeChannelRegistry();
    registry.register({
      provider: {
        id: "notification",
        listChannels: async ({ verifiedEmail }) => (verifiedEmail ? [email, chat] : [chat]),
        deliver: async ({ channelId }) => {
          delivered.push(channelId);
          return { ok: true };
        },
      },
      owner: { pluginId: "notification" },
    });
    const message = { title: "t", body: "b", action: { label: "l", url: "u" } };
    // An email channel without a verified address is never delivered to,
    // even if a caller names it.
    expect(
      await registry.deliver({ userId: "u", verifiedEmail: undefined, channelId: email.id, message }),
    ).toEqual({ ok: false, code: "unknown-channel" });
    expect(
      await registry.deliver({ userId: "u", verifiedEmail: undefined, channelId: "chat:forged", message }),
    ).toEqual({ ok: false, code: "unknown-channel" });
    expect(
      await registry.deliver({ userId: "u", verifiedEmail: undefined, channelId: chat.id, message }),
    ).toEqual({ ok: true });
    expect(delivered).toEqual([chat.id]);
  });

  it("throws on a duplicate provider id, naming both plugins", () => {
    const registry = createLinkCodeChannelRegistry();
    const provider = {
      id: "main",
      listChannels: async () => [],
      deliver: async () => ({ ok: true as const }),
    };
    registry.register({ provider, owner: { pluginId: "notification" } });
    expect(() =>
      registry.register({ provider, owner: { pluginId: "notification" } }),
    ).toThrow(/registered it twice/);
  });

  it("stops offering an uninstalled plugin's provider", async () => {
    const registry = createLinkCodeChannelRegistry();
    registry.register({
      provider: {
        id: "main",
        listChannels: async () => [chat],
        deliver: async () => ({ ok: true }),
      },
      owner: { pluginId: "link-code-owner" },
    });
    expect(await registry.listChannels({ userId: "u", verifiedEmail: undefined })).toEqual([
      offeredChat,
    ]);
    unregisterAllRegistriesByOwner({ pluginId: "link-code-owner" });
    expect(await registry.listChannels({ userId: "u", verifiedEmail: undefined })).toEqual([]);
  });

  it("a failing provider lists nothing instead of breaking the page", async () => {
    const errors: unknown[] = [];
    const registry = createLinkCodeChannelRegistry({ onProviderError: (e) => errors.push(e) });
    registry.register({
      provider: {
        id: "main",
        listChannels: async () => {
          throw new Error("boom");
        },
        deliver: async () => ({ ok: true }),
      },
      owner: { pluginId: "notification" },
    });
    expect(await registry.listChannels({ userId: "u", verifiedEmail: "a@b.c" })).toEqual([]);
    expect(errors).toHaveLength(1);
  });
});

describe("linkFlowState (what the waiting browser is told)", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  const later = new Date("2026-01-01T12:10:00Z");
  const earlier = new Date("2026-01-01T11:50:00Z");

  it("a pending, unexpired request with a valid flow is live", () => {
    expect(
      linkFlowState({ flowExpiresAt: later, requestStatus: "pending", requestExpiresAt: later, now }),
    ).toBe("live");
  });

  it("a request denied via This wasn't me (or an admin) reports denied while the flow is valid", () => {
    expect(
      linkFlowState({ flowExpiresAt: later, requestStatus: "denied", requestExpiresAt: later, now }),
    ).toBe("denied");
    // Even when the request itself has passed its expiry: it was decided.
    expect(
      linkFlowState({ flowExpiresAt: later, requestStatus: "denied", requestExpiresAt: earlier, now }),
    ).toBe("denied");
  });

  it("an expired flow says nothing, whatever the request status", () => {
    for (const requestStatus of ["pending", "denied", "approved"]) {
      expect(
        linkFlowState({ flowExpiresAt: earlier, requestStatus, requestExpiresAt: later, now }),
      ).toBe("none");
    }
  });

  it("approved or expired requests are no longer pending", () => {
    expect(
      linkFlowState({ flowExpiresAt: later, requestStatus: "approved", requestExpiresAt: later, now }),
    ).toBe("none");
    expect(
      linkFlowState({ flowExpiresAt: later, requestStatus: "pending", requestExpiresAt: earlier, now }),
    ).toBe("none");
  });
});

describe("bootstrapSafeChannels (M4)", () => {
  const channels = [
    { id: "email:smtp", kind: "email", requiresVerifiedEmail: true },
    { id: "chat:telegram", kind: "chat", requiresVerifiedEmail: false },
  ];

  it("keeps every channel of an account with its own password", () => {
    expect(bootstrapSafeChannels({ channels, adminSetPassword: false })).toEqual(channels);
  });

  it("keeps only the verified-email channel for an account still on its administrator-set password", () => {
    expect(bootstrapSafeChannels({ channels, adminSetPassword: true })).toEqual([
      { id: "email:smtp", kind: "email", requiresVerifiedEmail: true },
    ]);
  });
});
