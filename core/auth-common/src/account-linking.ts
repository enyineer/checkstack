import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";

/**
 * Account linking and email trust, shared by the auth backend, the sign-in
 * strategies (LDAP, SAML) and the frontend.
 *
 * Checkstack never links an external identity to an existing user because the
 * email addresses match: whoever controls an IdP or directory entry carrying a
 * victim's address would become the victim. An external identity is linked
 * only when
 *
 * - (a) the signed-in user started a "Connect" for it (a session-bound link
 *   intent),
 * - (b) an administrator approved a link request, or
 * - (c) the target user was created by an administrator and has never signed
 *   in (the admin vouched for the address), or
 * - (d) the owner of the existing account approved the request with a code
 *   sent to a channel that account had already confirmed (a verified email or
 *   a linked chat account), from the browser that made the sign-in.
 */

/** Synthetic email domain the LDAP strategy uses when the directory has no mail attribute. */
export const LDAP_PLACEHOLDER_EMAIL_DOMAIN = "ldap.local";

/**
 * Whether an address is a placeholder a strategy synthesized (no real mailbox),
 * e.g. `jdoe@ldap.local`. A placeholder is never marked verified.
 */
export function isPlaceholderEmail({ email }: { email: string }): boolean {
  return email
    .trim()
    .toLowerCase()
    .endsWith(`@${LDAP_PLACEHOLDER_EMAIL_DOMAIN}`);
}

/**
 * Error code a sign-in redirects to (`/auth/error?error=<code>`) when the
 * identity is unknown but its email matches an existing user: a link request
 * was created and waits for an administrator.
 */
export const LINK_REQUEST_PENDING_CODE = "link_request_pending";

/** better-auth's own code when it refuses to link an OAuth account. */
export const ACCOUNT_NOT_LINKED_CODE = "account_not_linked";

/**
 * Error code the OAuth callback redirects with (`/auth/error?error=<code>`)
 * when a Connect is refused because the account is still on its
 * administrator-set password. The session may be whoever knew that password,
 * so it may not attach an identity that would survive the real person's
 * takeover.
 */
export const BOOTSTRAP_CONNECT_REFUSED_CODE = "bootstrap_connect_refused";

/**
 * User-facing text for {@link BOOTSTRAP_CONNECT_REFUSED_CODE}. Shared so the
 * backend refuses with the same words the error page shows.
 */
export const BOOTSTRAP_CONNECT_REFUSED_MESSAGE =
  "An administrator set this account's password. Sign in with this sign-in method from the sign-in page instead (an administrator approves the link), so the password set for you is retired.";

/** User-facing text for {@link LINK_REQUEST_PENDING_CODE}. */
export const LINK_REQUEST_PENDING_MESSAGE =
  "An account with this email address already exists, so this sign-in is waiting for administrator approval. " +
  "To use it right away, sign in with your existing method and connect it under Settings > Profile > Sign-in methods.";

/** User-facing text when a Connect could not complete (expired or reused link). */
export const LINK_INTENT_INVALID_MESSAGE =
  "This connect request expired or was already used. Start it again from Settings > Profile > Sign-in methods.";

/**
 * User-facing text when a Connect reaches the strategy from a browser that is
 * not the one that started it (no session of the minting user, or no binding
 * cookie at the SAML ACS). A link intent travels in URLs and through the IdP,
 * so the token alone never proves who is connecting.
 */
export const LINK_INTENT_BROWSER_MISMATCH_MESSAGE =
  "This connect request must be finished in the browser that started it, while signed in. Start it again from Settings > Profile > Sign-in methods.";

/**
 * A link intent as a strategy presents it to `upsertExternalUser`: the token
 * the browser carried through the external flow AND the binding secret the
 * strategy obtained from `bindLinkIntent` for the browser session that minted
 * it. The token alone is never enough (it travels in URLs and RelayState).
 */
export const BoundLinkIntentSchema = z.object({
  token: z.string().min(1).max(200),
  binding: z.string().min(1).max(200),
});
export type BoundLinkIntent = z.infer<typeof BoundLinkIntentSchema>;

/** User-facing text when the external identity already belongs to someone else. */
export const IDENTITY_OWNED_BY_OTHER_USER_MESSAGE =
  "This sign-in is already connected to a different Checkstack account.";

/** Query / body parameter that carries a link intent through an external flow. */
export const LINK_INTENT_PARAM = "linkIntent";

export const LinkRequestStatusSchema = z.enum(["pending", "approved", "denied"]);
export type LinkRequestStatus = z.infer<typeof LinkRequestStatusSchema>;

/** One admin-reviewable link request. */
export const AccountLinkRequestSchema = z.object({
  id: ResourceIdSchema,
  providerId: z.string(),
  /** External account id (LDAP username, SAML NameID, GitHub user id). */
  accountId: z.string(),
  /** Email the external sign-in asserted. */
  assertedEmail: z.string(),
  assertedName: z.string().nullable(),
  targetUserId: ResourceIdSchema,
  targetUserName: z.string(),
  targetUserEmail: z.string(),
  status: LinkRequestStatusSchema,
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
  expiresAt: z.coerce.date(),
  /** `true` for a pending request whose expiry passed (shown, not approvable). */
  expired: z.boolean(),
  decidedAt: z.coerce.date().nullable(),
  decidedBy: z.string().nullable(),
});
export type AccountLinkRequest = z.infer<typeof AccountLinkRequestSchema>;

export const IdentityAuditActionSchema = z.enum([
  "email-marked-verified",
  "link-request-approved",
  "link-request-denied",
  "sign-in-method-connected",
  "linked-invited-user",
  /** Break-glass CLI turned password login back on. */
  "password-login-re-enabled",
  /** The account owner approved a link request with a code sent to a confirmed channel. */
  "link-request-approved-by-owner",
  /** The account owner said "This wasn't me": the request is denied. */
  "link-request-reported-not-me",
  /**
   * The real person took over an account still on its administrator-set
   * password (an external identity was linked without a session of the
   * account, or directory role sync added roles): the password, other sign-in
   * methods, sessions, personal access tokens, OAuth grants and owned OAuth
   * clients were revoked. The id predates that scope and is stored.
   */
  "admin-set-password-removed",
  /**
   * The migration that made email unique regardless of case renamed this
   * user's address (a later case variant of an existing one).
   */
  "email-deduplicated",
  /** An administrator disabled the account. */
  "user-disabled",
  "user-enabled",
  /** An administrator revoked API tokens or connected apps of another user. */
  "user-access-revoked",
  /** Somebody who signs in through a provider also set a password. */
  "password-added",
  /**
   * An administrator vouched a personal-channel identity (for example a
   * Backstage user mapped to a Checkstack account by a directory key): the
   * admin-mapped link, not proof by the person.
   */
  "channel-identity-vouched",
  /** A personal-channel identity link was removed (a disconnect). */
  "channel-identity-disconnected",
  /**
   * An administrator applied a directory (Backstage) team sync: the teams it
   * created/updated and the members it added or removed. One entry per apply,
   * with the acting admin.
   */
  "team-sync-applied",
]);
export type IdentityAuditAction = z.infer<typeof IdentityAuditActionSchema>;

export const IdentityAuditEventSchema = z.object({
  id: ResourceIdSchema,
  createdAt: z.coerce.date(),
  /** User id of the actor, `cli` for the break-glass script, `system` otherwise. */
  actorId: z.string(),
  actorName: z.string().nullable(),
  action: IdentityAuditActionSchema,
  targetUserId: z.string().nullable(),
  targetUserName: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
});
export type IdentityAuditEvent = z.infer<typeof IdentityAuditEventSchema>;

/** One sign-in method linked to the caller's account. */
export const LinkedSignInMethodSchema = z.object({
  providerId: z.string(),
  linkedAt: z.coerce.date(),
});

// ---------------------------------------------------------------------------
// Approve a link request yourself with a code ("Send me a code")
// ---------------------------------------------------------------------------

/**
 * `coreServices.verification` purpose of a link code. The subject is the link
 * request id and the code is bound to the EXISTING user the request targets.
 */
export const LINK_CODE_PURPOSE = "auth.link-identity";

/**
 * HttpOnly cookie that ties a pending link request to the browser that made
 * the external sign-in. Only that browser can ask for a code and enter it.
 */
export const LINK_FLOW_COOKIE = "checkstack_link_flow";

/** How long the browser that made the sign-in can finish it with a code. */
export const LINK_FLOW_TTL_MS = 30 * 60 * 1000;

/** Lifetime of one link code. */
export const LINK_CODE_TTL_MS = 10 * 60 * 1000;

/**
 * A channel the existing account confirmed before this request: a verified
 * email address (never a placeholder) or a linked chat account. The label is
 * masked: the browser asking for the code may be an attacker.
 */
export const LinkCodeChannelSchema = z.object({
  id: z.string().min(1).max(300),
  /**
   * What the channel is (`"email"`, `"chat"`, `"push"`, ...). Open: a delivery
   * plugin may offer a kind this package never heard of; the browser shows the
   * label and, at most, picks an icon by kind.
   */
  kind: z.string().min(1).max(50),
  label: z.string(),
});
export type LinkCodeChannel = z.infer<typeof LinkCodeChannelSchema>;

/** What the waiting page of the browser that made the sign-in may show. */
export const PendingLinkSchema = z.discriminatedUnion("status", [
  /** No pending sign-in in this browser (no cookie, expired, or decided). */
  z.object({
    status: z.literal("none"),
    /**
     * `true` when this browser's sign-in was denied ("This wasn't me" or an
     * administrator) while it was waiting, so the waiting page can say so
     * instead of waiting forever. Absent otherwise.
     */
    denied: z
      .boolean()
      .optional()
      .describe(
        "True when the request of this browser was denied while it was waiting.",
      ),
  }),
  z.object({
    status: z.literal("pending"),
    /** Display name of the sign-in method (e.g. "SAML SSO"). */
    providerName: z.string(),
    /** The identity the sign-in asserted (account id, name, email). */
    assertedIdentity: z.string(),
    /** Confirmed channels a code can go to. Empty: only an administrator can approve. */
    channels: z.array(LinkCodeChannelSchema),
    /** The open code of this browser, if one was sent. */
    codeSent: z
      .object({ channelId: z.string(), expiresAt: z.coerce.date() })
      .nullable(),
  }),
]);
export type PendingLink = z.infer<typeof PendingLinkSchema>;

export const SendLinkCodeResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), expiresAt: z.coerce.date() }),
  z.object({
    ok: z.literal(false),
    reason: z.enum([
      /** No pending sign-in in this browser. */
      "no-pending-link",
      /** The channel is not a confirmed channel of the account. */
      "unknown-channel",
      "rate-limited",
      "delivery-failed",
    ]),
    retryAfterMs: z.number().int().nonnegative().optional(),
  }),
]);
export type SendLinkCodeResult = z.infer<typeof SendLinkCodeResultSchema>;

export const ConfirmLinkCodeResultSchema = z.discriminatedUnion("ok", [
  /** Linked and signed in: the browser now holds a session. */
  z.object({ ok: z.literal(true) }),
  z.object({
    ok: z.literal(false),
    reason: z.enum([
      "no-pending-link",
      /** No code was sent in this browser, or it was replaced or used. */
      "no-code",
      "wrong",
      "expired",
      "locked",
      /** The external account was linked to another user meanwhile. */
      "identity-owned-by-other-user",
    ]),
    attemptsLeft: z.number().int().nonnegative().optional(),
  }),
]);
export type ConfirmLinkCodeResult = z.infer<typeof ConfirmLinkCodeResultSchema>;

/** A link request as the account it targets sees it ("This wasn't me"). */
export const MyLinkRequestSchema = z.object({
  id: ResourceIdSchema,
  providerName: z.string(),
  assertedIdentity: z.string(),
  status: LinkRequestStatusSchema,
  createdAt: z.coerce.date(),
  expired: z.boolean(),
});
export type MyLinkRequest = z.infer<typeof MyLinkRequestSchema>;

/**
 * How a link request names who is asking, e.g. `"jdoe" (Jane Doe, jane@acme.com)`.
 * Shown to the account owner in the code message and on "This wasn't me".
 */
export function describeAssertedIdentity({
  accountId,
  assertedName,
  assertedEmail,
}: {
  accountId: string;
  assertedName: string | null | undefined;
  assertedEmail: string;
}): string {
  const extras = [assertedName?.trim(), assertedEmail.trim()].filter(
    (part): part is string => !!part && part !== accountId,
  );
  const unique = [...new Set(extras)];
  return unique.length > 0
    ? `"${accountId}" (${unique.join(", ")})`
    : `"${accountId}"`;
}
