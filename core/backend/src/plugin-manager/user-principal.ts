import type { AuthUser, Logger, RpcClient } from "@checkstack/backend-api";
import type { AuthApi } from "@checkstack/auth-common";
import type { InferClient } from "@checkstack/common";

/**
 * Resolve a verified `userPrincipal` token into a real `user` principal.
 *
 * The user's CURRENT roles, access rules and team memberships are read live, so
 * the call that follows runs through the normal access-rule and team-scope
 * enforcement and sees changes (a role revoked a minute ago) immediately. It is
 * never a trusted `service`. A missing user or any lookup failure returns
 * `undefined` (unauthenticated): fail closed, never fall back to a broader
 * principal.
 */
export async function resolveUserPrincipal({
  userId,
  authClient,
  logger,
}: {
  userId: string;
  authClient: InferClient<typeof AuthApi>;
  logger: Pick<Logger, "error">;
}): Promise<AuthUser | undefined> {
  try {
    const enriched = await authClient.enrichUserPrincipal({ userId });
    if (!enriched) return undefined;
    return {
      type: "user",
      id: enriched.id,
      name: enriched.name,
      roles: enriched.roles,
      accessRules: enriched.accessRules,
      teamIds: enriched.teamIds,
    };
  } catch (error) {
    logger.error(
      `[auth] user-principal enrichment failed for ${userId}; denying. Error: ${error}`,
    );
    return undefined;
  }
}

/**
 * Factory behind `hostServices.rpcClientAsUser`. A FRESH short-lived token is
 * minted PER REQUEST (so a long-lived client never holds an expired one) and
 * carries nothing but the user id; the receiving `authenticate` resolves it
 * with `resolveUserPrincipal`.
 */
export function createRpcClientAsUser({
  apiBaseUrl,
  sign,
  createClient,
}: {
  apiBaseUrl: string;
  sign: (payload: Record<string, unknown>) => Promise<string>;
  createClient: (args: { baseUrl: string; fetch: typeof fetch }) => RpcClient;
}): (args: { userId: string }) => Promise<RpcClient> {
  return async ({ userId }) => {
    const authedFetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      const token = await sign({ userPrincipal: userId });
      const headers = new Headers(init?.headers);
      headers.set("Authorization", `Bearer ${token}`);
      return fetch(input, { ...init, headers });
    }) as typeof fetch;
    return createClient({ baseUrl: apiBaseUrl, fetch: authedFetch });
  };
}
