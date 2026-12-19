import { isPlaceholderEmail } from "@checkstack/auth-common";

/**
 * Account-linking decisions. Kept PURE so every branch is pinned by a
 * behavioral test (`external-login.test.ts`); the router and the better-auth
 * hooks only gather the facts and act on the verdict.
 *
 * An external identity is `(providerId, accountId)`: the LDAP username, the
 * SAML NameID, the GitHub user id. Email is NEVER an identity. An identity
 * that is not yet bound to a user is linked to an existing user only when
 *
 * - (a) that user started a "Connect" for it (a session-bound link intent),
 * - (b) an administrator approved a link request (approval writes the account
 *   row, so the next sign-in is case "existing-account"), or
 * - (c) the user was created by an administrator and has never signed in.
 *
 * Everything else that matches an existing user's email becomes a link
 * request for an administrator. A malicious or misconfigured IdP asserting a
 * victim's email therefore gets a request, never the victim's account.
 */
export type ExternalLoginDecision =
  /** The identity already belongs to this user: sign in. */
  | { kind: "existing-account"; userId: string }
  /** Bind the identity to this user now (case (a) or (c)). */
  | { kind: "link"; userId: string; reason: "intent" | "invited" }
  /** Email matches an existing user: record a link request, do not sign in. */
  | { kind: "request-link"; targetUserId: string }
  /** No match: create a new user (subject to registration settings). */
  | { kind: "create" }
  /** A Connect that cannot complete. Never falls back to a plain sign-in. */
  | { kind: "refuse"; reason: "intent-invalid" | "identity-owned-by-other-user" };

/** What the caller knows about a link intent presented with the sign-in. */
export type LinkIntentFact =
  /** No intent presented: an ordinary sign-in. */
  | { kind: "none" }
  /** A live, unconsumed intent for this provider, minted by `userId`. */
  | { kind: "valid"; userId: string }
  /** Presented but expired, consumed, for another provider or its session ended. */
  | { kind: "invalid" };

export function decideExternalLogin({
  accountOwnerUserId,
  linkIntent,
  emailMatch,
}: {
  /** Owner of the account row (providerId, accountId), if one exists. */
  accountOwnerUserId: string | undefined;
  linkIntent: LinkIntentFact;
  /** The user whose email equals the asserted email, if any. */
  emailMatch: { userId: string; invitedPending: boolean } | undefined;
}): ExternalLoginDecision {
  if (linkIntent.kind === "invalid") {
    return { kind: "refuse", reason: "intent-invalid" };
  }
  if (linkIntent.kind === "valid") {
    if (accountOwnerUserId === undefined) {
      return { kind: "link", userId: linkIntent.userId, reason: "intent" };
    }
    return accountOwnerUserId === linkIntent.userId
      ? { kind: "existing-account", userId: accountOwnerUserId }
      : { kind: "refuse", reason: "identity-owned-by-other-user" };
  }
  if (accountOwnerUserId !== undefined) {
    return { kind: "existing-account", userId: accountOwnerUserId };
  }
  if (emailMatch) {
    return emailMatch.invitedPending
      ? { kind: "link", userId: emailMatch.userId, reason: "invited" }
      : { kind: "request-link", targetUserId: emailMatch.userId };
  }
  return { kind: "create" };
}

/**
 * better-auth (GitHub and any other social provider) creates an account row in
 * three situations; this decides whether one may be written. `account` is the
 * row better-auth is about to insert, `userId` the user it would attach to.
 */
export type SocialAccountDecision = "allow" | "request-link";

export function decideSocialAccountCreate({
  isPasswordAccount,
  userCreatedInThisRequest,
  linkIntentUserId,
  accountUserId,
  targetInvitedPending,
}: {
  /**
   * The account is a better-auth email and password account
   * (`isPasswordAccountProvider`), not an external identity.
   */
  isPasswordAccount: boolean;
  /** better-auth created the target user in this same request (a sign-up). */
  userCreatedInThisRequest: boolean;
  /** `link.userId` of the signed, server-side OAuth state of an explicit Connect. */
  linkIntentUserId: string | undefined;
  accountUserId: string;
  targetInvitedPending: boolean;
}): SocialAccountDecision {
  // The password account of a sign-up or of the signed-in user's own
  // "set password": never an external identity.
  if (isPasswordAccount) return "allow";
  // A brand-new user gets its first account: nothing to hijack.
  if (userCreatedInThisRequest) return "allow";
  // (a) The signed-in user connected this provider (better-auth `linkSocial`).
  if (linkIntentUserId !== undefined && linkIntentUserId === accountUserId) {
    return "allow";
  }
  // (c) Admin-invited and never signed in.
  if (targetInvitedPending) return "allow";
  // Implicit, email-matched link to an existing user: never.
  return "request-link";
}

/**
 * Whether a sign-in proves the stored address: the IdP asserted exactly the
 * stored email (case-insensitive) and it is not a synthesized placeholder.
 */
export function shouldMarkEmailVerified({
  assertedEmail,
  storedEmail,
  emailIsPlaceholder,
}: {
  assertedEmail: string;
  storedEmail: string;
  emailIsPlaceholder: boolean;
}): boolean {
  if (emailIsPlaceholder) return false;
  if (isPlaceholderEmail({ email: assertedEmail })) return false;
  return (
    assertedEmail.trim().toLowerCase() === storedEmail.trim().toLowerCase()
  );
}

/**
 * Lockout guard for disabling a sign-in strategy: afterwards at least one
 * platform admin must still have a linked account on an ENABLED strategy.
 * Turning off password login therefore needs an admin who connected SSO,
 * LDAP or GitHub first.
 */
export function checkSignInLockout({
  admins,
  enabledStrategyIdsAfter,
}: {
  admins: ReadonlyArray<{ userId: string; providerIds: readonly string[] }>;
  enabledStrategyIdsAfter: ReadonlySet<string>;
}): { ok: true } | { ok: false; message: string } {
  const someAdminCanSignIn = admins.some((admin) =>
    admin.providerIds.some((providerId) =>
      enabledStrategyIdsAfter.has(providerId),
    ),
  );
  if (someAdminCanSignIn) return { ok: true };
  return {
    ok: false,
    message:
      "No administrator could sign in afterwards. Before turning this off, an administrator must connect another enabled sign-in method under Settings > Profile > Sign-in methods.",
  };
}
