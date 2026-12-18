import { describe, expect, it } from "bun:test";
import {
  checkSignInLockout,
  decideExternalLogin,
  decideSocialAccountCreate,
  shouldMarkEmailVerified,
} from "./external-login";

const none = { kind: "none" } as const;

describe("decideExternalLogin", () => {
  it("signs in the owner of an existing (provider, accountId) account", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: "u1",
        linkIntent: none,
        emailMatch: { userId: "u2", invitedPending: false },
      }),
    ).toEqual({ kind: "existing-account", userId: "u1" });
  });

  it("HIJACK: an unknown identity asserting a victim's email never links, it requests", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: undefined,
        linkIntent: none,
        emailMatch: { userId: "victim", invitedPending: false },
      }),
    ).toEqual({ kind: "request-link", targetUserId: "victim" });
  });

  it("links an unknown identity to an admin-invited user who never signed in", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: undefined,
        linkIntent: none,
        emailMatch: { userId: "invited", invitedPending: true },
      }),
    ).toEqual({ kind: "link", userId: "invited", reason: "invited" });
  });

  it("creates a user when nothing matches", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: undefined,
        linkIntent: none,
        emailMatch: undefined,
      }),
    ).toEqual({ kind: "create" });
  });

  it("links to the intent's user, whatever email the IdP asserts", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: undefined,
        linkIntent: { kind: "valid", userId: "me" },
        emailMatch: { userId: "someone-else", invitedPending: false },
      }),
    ).toEqual({ kind: "link", userId: "me", reason: "intent" });
  });

  it("a Connect of an identity I already own is a plain sign-in", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: "me",
        linkIntent: { kind: "valid", userId: "me" },
        emailMatch: undefined,
      }),
    ).toEqual({ kind: "existing-account", userId: "me" });
  });

  it("refuses a Connect of an identity owned by another user", () => {
    expect(
      decideExternalLogin({
        accountOwnerUserId: "other",
        linkIntent: { kind: "valid", userId: "me" },
        emailMatch: undefined,
      }),
    ).toEqual({ kind: "refuse", reason: "identity-owned-by-other-user" });
  });

  it("refuses an invalid intent instead of falling back to a sign-in", () => {
    for (const accountOwnerUserId of [undefined, "u1"]) {
      expect(
        decideExternalLogin({
          accountOwnerUserId,
          linkIntent: { kind: "invalid" },
          emailMatch: undefined,
        }),
      ).toEqual({ kind: "refuse", reason: "intent-invalid" });
    }
  });
});

describe("decideSocialAccountCreate", () => {
  const base = {
    isPasswordAccount: false,
    userCreatedInThisRequest: false,
    linkIntentUserId: undefined,
    accountUserId: "victim",
    targetInvitedPending: false,
  };

  it("HIJACK: an implicit email-matched GitHub link becomes a link request", () => {
    expect(decideSocialAccountCreate(base)).toBe("request-link");
  });

  it("allows the first account of a user created in the same request", () => {
    expect(
      decideSocialAccountCreate({ ...base, userCreatedInThisRequest: true }),
    ).toBe("allow");
  });

  it("allows an explicit Connect bound to the same user", () => {
    expect(
      decideSocialAccountCreate({ ...base, linkIntentUserId: "victim" }),
    ).toBe("allow");
  });

  it("does not allow a Connect state minted by a different user", () => {
    expect(
      decideSocialAccountCreate({ ...base, linkIntentUserId: "attacker" }),
    ).toBe("request-link");
  });

  it("allows linking an admin-invited user who never signed in", () => {
    expect(
      decideSocialAccountCreate({ ...base, targetInvitedPending: true }),
    ).toBe("allow");
  });

  it("always allows the credential (password) account", () => {
    expect(decideSocialAccountCreate({ ...base, isPasswordAccount: true })).toBe(
      "allow",
    );
  });
});

describe("shouldMarkEmailVerified", () => {
  it("verifies when the asserted email equals the stored one (case-insensitive)", () => {
    expect(
      shouldMarkEmailVerified({
        assertedEmail: "Jane@Example.com",
        storedEmail: "jane@example.com",
        emailIsPlaceholder: false,
      }),
    ).toBe(true);
  });

  it("does not verify a self-edited address the IdP did not assert", () => {
    expect(
      shouldMarkEmailVerified({
        assertedEmail: "jane@example.com",
        storedEmail: "jane.private@example.org",
        emailIsPlaceholder: false,
      }),
    ).toBe(false);
  });

  it("never verifies an LDAP placeholder", () => {
    expect(
      shouldMarkEmailVerified({
        assertedEmail: "jdoe@ldap.local",
        storedEmail: "jdoe@ldap.local",
        emailIsPlaceholder: false,
      }),
    ).toBe(false);
    expect(
      shouldMarkEmailVerified({
        assertedEmail: "jdoe@example.com",
        storedEmail: "jdoe@example.com",
        emailIsPlaceholder: true,
      }),
    ).toBe(false);
  });
});

describe("checkSignInLockout", () => {
  it("refuses when no admin keeps an enabled method", () => {
    const result = checkSignInLockout({
      admins: [{ userId: "a", providerIds: ["credential"] }],
      enabledStrategyIdsAfter: new Set(["github"]),
    });
    expect(result.ok).toBe(false);
  });

  it("allows when one admin connected another enabled method", () => {
    expect(
      checkSignInLockout({
        admins: [
          { userId: "a", providerIds: ["credential"] },
          { userId: "b", providerIds: ["credential", "saml"] },
        ],
        enabledStrategyIdsAfter: new Set(["saml"]),
      }),
    ).toEqual({ ok: true });
  });

  it("refuses when there is no admin at all", () => {
    expect(
      checkSignInLockout({
        admins: [],
        enabledStrategyIdsAfter: new Set(["credential"]),
      }).ok,
    ).toBe(false);
  });
});
