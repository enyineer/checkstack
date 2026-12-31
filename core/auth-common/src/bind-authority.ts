import { isRuleGranted } from "@checkstack/common";

/**
 * Bind-authority predicate for automation service accounts.
 *
 * An automation runs as a referenced application (service account). To prevent
 * privilege escalation, a user may only bind an application whose effective
 * access rules AND teams are a SUBSET of their own - a user can never grant an
 * automation more authority than they themselves hold.
 *
 * Rules:
 * - A caller holding `*` (admin) may bind any application.
 * - An application holding `*` may only be bound by a `*`-holding caller.
 * - Otherwise every one of the application's access rules must be granted by
 *   the caller's access rules (an exact match or a higher level of the same
 *   resource, see `isRuleGranted`), and the caller must be in every team the
 *   application is in: a team's roles are not access rules, but they reach
 *   systems (private ones too) just the same.
 *
 * This is the single source of truth for the check, used both by the auth
 * backend's `getBindableApplications` (the picker) and by the automation
 * backend's create/update handler (the enforced gate at save time).
 */
export function isApplicationBindable({
  appAccessRules,
  callerAccessRules,
  appTeamIds,
  callerTeamIds,
}: {
  appAccessRules: readonly string[];
  callerAccessRules: readonly string[];
  /** The teams the application is in. */
  appTeamIds: readonly string[];
  /** The teams the caller is a member of. */
  callerTeamIds: readonly string[];
}): boolean {
  if (callerAccessRules.includes("*")) return true;
  if (appAccessRules.includes("*")) return false;
  if (!appTeamIds.every((teamId) => callerTeamIds.includes(teamId))) return false;
  // A higher level held by the caller implies the lower ones (`x.y.manage`
  // covers an app rule `x.y.read`), same as every other rule check.
  return appAccessRules.every((rule) =>
    isRuleGranted({ granted: callerAccessRules, rule }),
  );
}
