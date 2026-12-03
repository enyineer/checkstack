/**
 * Account-resolution decision for an external (LDAP / SAML / custom) login.
 *
 * Linking an external identity to an existing Checkstack user purely because
 * the e-mail address matches is an account-takeover vector: anyone who controls
 * a directory / IdP entry with the victim's address (a misconfigured or
 * multi-tenant IdP, a self-service directory field, ...) becomes the victim.
 * Strategies therefore expose `linkExistingAccountsByEmail`; it is `true` for
 * configs saved before the setting existed (historical behavior) and `false`
 * for new configs.
 *
 * Kept PURE so every branch is pinned by a behavioral test.
 */
export type ExternalLoginDecision =
  /** The identity already belongs to this user: log in. */
  | { kind: "existing-account"; userId: string }
  /** Link the identity to the e-mail-matched user (setting enabled). */
  | { kind: "link-by-email"; userId: string }
  /** An e-mail match exists but linking is disabled: refuse. */
  | { kind: "refuse-link" }
  /** No match: create a new user (subject to registration settings). */
  | { kind: "create" };

export function decideExternalLogin({
  accountOwnerUserId,
  emailMatchUserId,
  emailMatchHasProviderAccount,
  linkExistingAccountsByEmail,
}: {
  /** Owner of the account row (providerId, accountId), if one exists. */
  accountOwnerUserId: string | undefined;
  /** User whose e-mail equals the asserted e-mail, if any. */
  emailMatchUserId: string | undefined;
  /** Whether that e-mail-matched user already has an account for this provider. */
  emailMatchHasProviderAccount: boolean;
  linkExistingAccountsByEmail: boolean;
}): ExternalLoginDecision {
  if (accountOwnerUserId) {
    return { kind: "existing-account", userId: accountOwnerUserId };
  }
  if (emailMatchUserId) {
    // A user that already signed in through this provider before (e.g. a SAML
    // IdP issuing transient NameIDs) keeps working regardless of the setting.
    if (emailMatchHasProviderAccount) {
      return { kind: "existing-account", userId: emailMatchUserId };
    }
    return linkExistingAccountsByEmail
      ? { kind: "link-by-email", userId: emailMatchUserId }
      : { kind: "refuse-link" };
  }
  return { kind: "create" };
}

/** User-facing message for {@link ExternalLoginDecision} `refuse-link`. */
export const REFUSE_LINK_MESSAGE =
  "An account with this email address already exists. Ask an administrator to " +
  "enable account linking for this sign-in method, or sign in with your " +
  "existing method.";
