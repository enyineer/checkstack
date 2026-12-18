import type { AuthUser } from "@checkstack/backend-api";

/**
 * The access-rule ids a principal holds, for a per-source gate. Pass the result
 * to `isAccessRuleSatisfied`.
 *
 * Service principals are trusted backend-to-backend callers - the RPC
 * middleware (`autoAuthMiddleware`) skips access-rule checks for them entirely -
 * so they are treated here as holding the wildcard `*`, matching that behaviour.
 * Real users and applications carry their own `accessRules`.
 */
export function principalGrantedRuleIds(
  principal: AuthUser,
): readonly string[] {
  if (principal.type === "service") return ["*"];
  return principal.accessRules ?? [];
}
