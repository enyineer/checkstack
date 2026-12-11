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
 *   in (the admin vouched for the address).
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

/** User-facing text for {@link LINK_REQUEST_PENDING_CODE}. */
export const LINK_REQUEST_PENDING_MESSAGE =
  "An account with this email address already exists, so this sign-in is waiting for administrator approval. " +
  "To use it right away, sign in with your existing method and connect it under Settings > Profile > Sign-in methods.";

/** User-facing text when a Connect could not complete (expired or reused link). */
export const LINK_INTENT_INVALID_MESSAGE =
  "This connect request expired or was already used. Start it again from Settings > Profile > Sign-in methods.";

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
export type LinkedSignInMethod = z.infer<typeof LinkedSignInMethodSchema>;
