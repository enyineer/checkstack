import { isAccessRuleSatisfied } from "@checkstack/common";
import { triageAccess } from "@checkstack/triage-common";

/**
 * Whether Home's dashboard view shows the "Sign in to see your systems" card.
 *
 * A guest sees only what the Anonymous role grants. When it holds "View what needs attention"
 * the triage Home view is a real page for them (the shell shows it first), so
 * the sign-in card would only get in the way; a guest without it would
 * otherwise see an empty page with no way forward, so they keep the card.
 */
export function showGuestSignInCard({
  sessionLoading,
  accessLoading,
  isAuthenticated,
  grantedRules,
}: {
  sessionLoading: boolean;
  accessLoading: boolean;
  isAuthenticated: boolean;
  grantedRules: readonly string[];
}): boolean {
  if (sessionLoading || accessLoading || isAuthenticated) return false;
  return !isAccessRuleSatisfied([...grantedRules], triageAccess.issues);
}
