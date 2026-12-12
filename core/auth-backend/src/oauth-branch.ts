import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { RealUser, ScopedQueryRunner } from "@checkstack/backend-api";
import {
  MCP_WRITE_TOOLS_MARKER,
  writeToolsLevelFromScopes,
} from "@checkstack/auth-common";
import { narrowScopes } from "./scope-narrowing";
import * as schema from "./schema";

// Re-export the shared bearer extractor so existing import sites in this
// plugin (index.ts) keep working without changing their import path.
export { opaqueBearerToken } from "@checkstack/backend-api";

/** Match Better Auth OAuth Provider's default SHA-256/base64url token storage. */
export function hashOAuthToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

/**
 * The introspected OAuth session — the subset of better-auth's
 * `OAuthAccessToken` row this branch needs. Tokens are OPAQUE (decision §11):
 * this is the result of a DB introspection, not a decoded JWT.
 */
/** Set (true) on a principal authenticated by an OAuth access token. */
export const OAUTH_PRINCIPAL_MARKER = "viaOAuthToken";

export interface IntrospectedOAuthSession {
  /** The bound principal's user id (`OAuthAccessToken.userId`). */
  userId: string;
  /** Space-delimited granted scopes (`OAuthAccessToken.scopes`). */
  scopes: string;
}

/**
 * Introspect an OPAQUE OAuth access token against the OAuth Provider-owned
 * `oauthAccessToken` table. Better Auth hashes opaque tokens by default, so the
 * lookup hashes the presented value before querying. Returns the session subset,
 * or `undefined` when the token is unknown, revoked, or expired.
 */
export async function introspectOpaqueToken({
  db,
  token,
  now = new Date(),
}: {
  db: ScopedQueryRunner<typeof schema>;
  token: string;
  now?: Date;
}): Promise<IntrospectedOAuthSession | undefined> {
  const storedToken = hashOAuthToken(token);
  const rows = await db
    .select({
      userId: schema.oauthAccessToken.userId,
      scopes: schema.oauthAccessToken.scopes,
      expiresAt: schema.oauthAccessToken.expiresAt,
      revoked: schema.oauthAccessToken.revoked,
    })
    .from(schema.oauthAccessToken)
    .where(eq(schema.oauthAccessToken.token, storedToken))
    .limit(1);

  const row = rows[0];
  if (!row || !row.userId || !row.scopes) return undefined;
  if (row.revoked || row.expiresAt.getTime() <= now.getTime()) {
    return undefined; // expired
  }
  return { userId: row.userId, scopes: row.scopes.join(" ") };
}

/**
 * The principal's LIVE rules + teams, resolved by the same machinery the UI
 * uses (`enrichUser`). Passed in so this module stays pure and DB-agnostic.
 */
export interface LivePrincipal {
  base: RealUser;
  /** All currently-registered qualified access-rule IDs (for bundle/admin expansion). */
  catalog: string[];
}

/**
 * Build a NARROWED principal from an introspected opaque OAuth token.
 *
 * The crux (decision 4, §6.3): enrich the bound user to their CURRENT full
 * access rules, then intersect with the token's granted scopes. Narrowing runs
 * live on every call, so a rule the principal has since lost is dropped on the
 * next call — strictly stronger than freezing claims into a JWT at mint.
 *
 * Returns `undefined` when the token has no granted scopes (it can do nothing,
 * so it is treated as unauthenticated rather than as a zero-rule principal).
 */
export function narrowedPrincipalFromSession({
  session,
  principal,
}: {
  session: IntrospectedOAuthSession;
  principal: LivePrincipal;
}): RealUser | undefined {
  const granted = session.scopes.split(" ").filter(Boolean);
  if (granted.length === 0) return undefined;

  const narrowedRules = narrowScopes({
    requested: granted,
    principalRules: principal.base.accessRules ?? [],
    catalog: principal.catalog,
  });

  // Narrow-only: accessRules is replaced by the (subset) narrowed set; teamIds
  // are inherited verbatim from the live enrichment.
  return {
    ...principal.base,
    accessRules: narrowedRules,
    // Marks a delegated (OAuth / MCP) principal, e.g. so it cannot mint a
    // personal access token.
    [OAUTH_PRINCIPAL_MARKER]: true,
    // The write level the user chose for this connection, read by the MCP
    // server and capped at the admin ceiling there. A token with no level scope
    // reads as `all` (its previous, ceiling-capped behaviour).
    [MCP_WRITE_TOOLS_MARKER]: writeToolsLevelFromScopes(granted),
  };
}
