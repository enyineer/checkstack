import type { AccountSessionKind } from "@checkstack/auth-common";
import type { AccountSessionService } from "./account-sessions";
import type { AuthCache } from "./auth-cache";

/**
 * Revoke one sign-in of `userId` and close the cookie-cache window for a
 * revoked browser session on every pod. `userId` is the ACCOUNT the sign-in
 * must belong to: the store scopes every delete to it, so an id from another
 * account revokes nothing.
 */
export async function revokeAccountSession({
  accountSessions,
  authCache,
  userId,
  kind,
  id,
}: {
  accountSessions: AccountSessionService;
  authCache: AuthCache;
  userId: string;
  kind: AccountSessionKind;
  id: string;
}): Promise<boolean> {
  if (kind === "oauth-client") {
    return accountSessions.revokeOAuthClient({ userId, clientId: id });
  }
  const revokedIds = await accountSessions.revokeBrowserSession({
    userId,
    sessionId: id,
  });
  await authCache.markSessionsRevoked(revokedIds);
  return revokedIds.length > 0;
}

/**
 * Sign `userId` out everywhere except `exceptSessionId`, optionally including
 * every OAuth client grant, and mark the revoked browser sessions in the
 * shared cache.
 */
export async function signOutEverywhere({
  accountSessions,
  authCache,
  userId,
  exceptSessionId,
  includeOAuthClients,
}: {
  accountSessions: AccountSessionService;
  authCache: AuthCache;
  userId: string;
  exceptSessionId?: string;
  includeOAuthClients: boolean;
}): Promise<{ revokedBrowserSessions: number; revokedOAuthClients: number }> {
  const { browserSessionIds, oauthClientIds } = await accountSessions.revokeAll(
    { userId, exceptSessionId, includeOAuthClients },
  );
  await authCache.markSessionsRevoked(browserSessionIds);
  return {
    revokedBrowserSessions: browserSessionIds.length,
    revokedOAuthClients: oauthClientIds.length,
  };
}
