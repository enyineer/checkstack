import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";

/**
 * The two ways a Checkstack account can be signed in:
 *
 * - `browser`: a Better Auth session (password, LDAP, SAML, social, ...),
 *   identified by the session row id.
 * - `oauth-client`: an OAuth / MCP client the user authorized, identified by
 *   its `client_id`. One entry per client, aggregating its consent and every
 *   live access / refresh token it holds for the user.
 */
export const accountSessionKindSchema = z.enum(["browser", "oauth-client"]);
export type AccountSessionKind = z.infer<typeof accountSessionKindSchema>;

/** One sign-in of an account, as listed on "Sessions and connected apps". */
export const accountSessionSchema = z.object({
  kind: accountSessionKindSchema,
  /** Session id (`browser`) or OAuth `client_id` (`oauth-client`). */
  id: z.string(),
  /** Human-readable label: "Firefox on macOS" or the client's name. */
  label: z.string(),
  userAgent: z.string().nullable(),
  /** Client IP, when known (browser sessions only). */
  ipAddress: z.string().nullable(),
  createdAt: z.coerce.date(),
  lastActiveAt: z.coerce.date(),
  /** When the sign-in ends unless renewed; `null` when nothing is live. */
  expiresAt: z.coerce.date().nullable(),
  /** Granted OAuth scopes (empty for browser sessions). */
  scopes: z.array(z.string()),
  /**
   * Whether the client holds an `offline_access` grant, i.e. tokens that
   * outlive the browser session they were issued in.
   */
  offlineAccess: z.boolean(),
  /** `true` only for the browser session making this request. */
  current: z.boolean(),
});
export type AccountSession = z.infer<typeof accountSessionSchema>;

export const accountSessionListSchema = z.object({
  sessions: z.array(accountSessionSchema),
});

export const revokeSessionInputSchema = z.object({
  kind: accountSessionKindSchema,
  id: ResourceIdSchema,
});

export const revokeSessionOutputSchema = z.object({
  /** `false` when nothing matched (already revoked, or not this account's). */
  revoked: z.boolean(),
});

export const revokeAllSessionsOptionsSchema = z.object({
  /**
   * Also revoke every OAuth / MCP client grant. Defaults to `true`: "sign out
   * everywhere" must not silently leave `offline_access` tokens alive.
   */
  includeOAuthClients: z.boolean().default(true),
});

export const revokeAllSessionsOutputSchema = z.object({
  revokedBrowserSessions: z.number().int().nonnegative(),
  revokedOAuthClients: z.number().int().nonnegative(),
});

/** An OAuth client registered with the Authorization Server (admin view). */
export const oauthClientSummarySchema = z.object({
  clientId: z.string(),
  name: z.string().nullable(),
  /** Registered via Dynamic Client Registration (no owning user). */
  dynamicallyRegistered: z.boolean(),
  redirectUris: z.array(z.string()),
  createdAt: z.coerce.date().nullable(),
  /** Distinct users holding a consent or a live token for this client. */
  connectedUsers: z.number().int().nonnegative(),
  /** Latest token issue across all users; `null` when never used. */
  lastActiveAt: z.coerce.date().nullable(),
  disabled: z.boolean(),
});
export type OAuthClientSummary = z.infer<typeof oauthClientSummarySchema>;
