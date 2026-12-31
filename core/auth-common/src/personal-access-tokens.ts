import { z } from "zod";
import { ResourceIdSchema } from "@checkstack/common";

/**
 * Personal access tokens (PATs): a bearer credential that acts as the user
 * who created it, with that user's LIVE permissions (never more). Accepted on
 * the REST/RPC API and the MCP endpoint.
 *
 * Token format: `ckpat_<tokenId>_<secret>`. Only a SHA-256 hash of the secret
 * is stored; the full token is shown exactly once, at creation.
 */
export const PERSONAL_ACCESS_TOKEN_PREFIX = "ckpat_";

/** Longest allowed lifetime. Every token expires; there is no "never". */
export const MAX_PERSONAL_ACCESS_TOKEN_DAYS = 365;

/** Lifetime used when the caller does not pick one. */
export const DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS = 90;

/** Most active (unrevoked, unexpired) tokens one user may hold. */
export const MAX_ACTIVE_PERSONAL_ACCESS_TOKENS = 50;

export const personalAccessTokenStatusSchema = z.enum([
  "active",
  "expired",
  "revoked",
]);
export type PersonalAccessTokenStatus = z.infer<
  typeof personalAccessTokenStatusSchema
>;

/** A token as listed: metadata only, never the secret or its hash. */
export const personalAccessTokenSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Display prefix (`ckpat_` + the first characters of the id). */
  prefix: z.string(),
  createdAt: z.date(),
  expiresAt: z.date(),
  lastUsedAt: z.date().nullable(),
  revokedAt: z.date().nullable(),
  status: personalAccessTokenStatusSchema,
});
export type PersonalAccessToken = z.infer<typeof personalAccessTokenSchema>;

export const createPersonalAccessTokenInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  expiresInDays: z
    .number()
    .int()
    .min(1)
    .max(MAX_PERSONAL_ACCESS_TOKEN_DAYS)
    .default(DEFAULT_PERSONAL_ACCESS_TOKEN_DAYS),
});

export const createPersonalAccessTokenOutputSchema = z.object({
  /** The full token. Shown once; it cannot be retrieved again. */
  token: z.string(),
  personalAccessToken: personalAccessTokenSchema,
});

export const revokePersonalAccessTokenInputSchema = z.object({
  id: ResourceIdSchema,
});

export const revokePersonalAccessTokenOutputSchema = z.object({
  revoked: z.boolean(),
});
