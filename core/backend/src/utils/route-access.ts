import { credentialAllowsEffect, type AuthUser } from "@checkstack/backend-api";
import { isRuleGranted } from "@checkstack/common";

/** Whether a caller may write on a route the RPC middleware does not guard. */
export function mayWriteOnRoute({
  user,
  granted,
  rule,
}: {
  user: AuthUser;
  granted: readonly string[];
  rule: string;
}): boolean {
  return (
    isRuleGranted({ granted: [...granted], rule }) &&
    credentialAllowsEffect({ user, effect: "mutate" })
  );
}

/**
 * Whose private live updates a WebSocket gets. Only a person has any, and a
 * connected app gets none: it is bounded by what the person granted it, which
 * this channel is not.
 */
export function privateChannelUserId({
  user,
}: {
  user: AuthUser | undefined;
}): string | undefined {
  return user?.type === "user" && user.credential?.kind !== "oauth-token"
    ? user.id
    : undefined;
}
