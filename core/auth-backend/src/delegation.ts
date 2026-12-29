import { ORPCError } from "@orpc/server";
import type { AuthUser } from "@checkstack/backend-api";
import { isRuleGranted } from "@checkstack/common";
import { ADMIN_ROLE_ID } from "./role-ids";

/**
 * Delegation guard: a caller may only hand out authority they hold themselves.
 *
 * Holding `auth.roles.manage` / `auth.users.manage` / `auth.applications` lets a
 * delegated (non-`*`) administrator assign roles, edit roles, and edit or
 * re-key API applications. Without this guard such a caller could escalate to
 * full admin (assign themselves - via a second account - the `admin` role, add
 * `*`-level rules to a role, or regenerate an admin application's secret and use
 * it). It is the rule half of what binding an automation service account asks
 * for (`isApplicationBindable`):
 *
 * - a `*` caller may do anything;
 * - a `*` grant (the admin role) can only be handed out by a `*` caller;
 * - otherwise every granted rule must be one the caller holds.
 *
 * Trusted services (S2S) are not subject to the check.
 */
export function rulesNotHeldByCaller({
  callerRules,
  rules,
}: {
  callerRules: readonly string[];
  rules: readonly string[];
}): string[] {
  if (callerRules.includes("*")) return [];
  return [
    ...new Set(
      rules.filter((rule) => !isRuleGranted({ granted: callerRules, rule })),
    ),
  ];
}

/** Throw FORBIDDEN unless the caller holds every rule in `rules`. */
export function assertCallerHoldsRules({
  caller,
  rules,
  action,
}: {
  caller: AuthUser | undefined;
  rules: readonly string[];
  /** Human-readable action for the error, e.g. "assign these roles". */
  action: string;
}): void {
  if (caller?.type === "service") return;
  const missing = rulesNotHeldByCaller({
    callerRules: caller?.accessRules ?? [],
    rules,
  });
  if (missing.length > 0) {
    throw new ORPCError("FORBIDDEN", {
      message:
        `You cannot ${action}: it would grant access rules you do not hold ` +
        `yourself (${missing.join(", ")}).`,
    });
  }
}

/** Throw FORBIDDEN unless the caller is in every team the application is in. */
export function assertCallerInTeamsOf({
  caller,
  applicationTeamIds,
  action,
}: {
  caller: AuthUser | undefined;
  applicationTeamIds: readonly string[];
  /** Human-readable action for the error, e.g. "modify this application". */
  action: string;
}): void {
  if (isWildcardOrService(caller)) return;
  const callerTeamIds = caller && caller.type !== "service" ? (caller.teamIds ?? []) : [];
  if (applicationTeamIds.every((teamId) => callerTeamIds.includes(teamId))) return;
  throw new ORPCError("FORBIDDEN", {
    message: `You cannot ${action}: it is in a team you are not a member of.`,
  });
}

/**
 * The team-based authority of a user: the teams they are a member of (every
 * grant a team holds reaches its members) and the teams they manage (they may
 * change the team's membership and grants).
 */
export interface TeamAuthority {
  memberOf: readonly string[];
  manages: readonly string[];
}

/** No team authority (an API application, or a user in no team). */
export const NO_TEAM_AUTHORITY: TeamAuthority = { memberOf: [], manages: [] };

/**
 * The teams of `target` whose authority `caller` does not hold. A membership is
 * held when the caller is a member OR a manager of that team (a manager can add
 * themselves, so acting as a member is no escalation); managing a team is held
 * only when the caller manages it too.
 */
export function teamsNotHeldByCaller({
  caller,
  target,
}: {
  caller: TeamAuthority;
  target: TeamAuthority;
}): { memberOf: string[]; manages: string[] } {
  const callerReach = new Set([...caller.memberOf, ...caller.manages]);
  const callerManages = new Set(caller.manages);
  return {
    memberOf: [...new Set(target.memberOf)].filter((t) => !callerReach.has(t)),
    manages: [...new Set(target.manages)].filter((t) => !callerManages.has(t)),
  };
}

/**
 * Delegation guard for actions that let someone else act AS a user: approving
 * an account link request onto them, or vouching for their email address.
 * A delegated (non-`*`) user manager may only do this for a user whose
 * authority they hold themselves: every effective access rule (from roles)
 * AND every team membership and team management (a team's grants on systems,
 * checks, incidents, ... reach its members; its managers change the team).
 * Otherwise whoever controls the linked identity (possibly the caller) could
 * sign in as a more privileged user, e.g. an administrator or the owner of a
 * team-private system. `*` callers and trusted services may act on anyone.
 * Pure; pinned per principal kind by `delegation.test.ts`.
 */
export function mayActAsUser({
  caller,
  callerTeams,
  targetRules,
  targetTeams,
}: {
  caller: AuthUser | undefined;
  /** The caller's own team authority (`NO_TEAM_AUTHORITY` for an application). */
  callerTeams: TeamAuthority;
  /** Effective access rules of the target user (`*` for an administrator). */
  targetRules: readonly string[];
  /** The target user's team authority. */
  targetTeams: TeamAuthority;
}): boolean {
  if (isWildcardOrService(caller)) return true;
  if (!caller || caller.type === "service") return false;
  if (
    rulesNotHeldByCaller({
      callerRules: caller.accessRules ?? [],
      rules: targetRules,
    }).length > 0
  ) {
    return false;
  }
  const missing = teamsNotHeldByCaller({
    caller: callerTeams,
    target: targetTeams,
  });
  return missing.memberOf.length === 0 && missing.manages.length === 0;
}

/** Whether the caller is a full (`*`) administrator or a trusted service. */
export function isWildcardOrService(caller: AuthUser | undefined): boolean {
  if (caller?.type === "service") return true;
  return (caller?.accessRules ?? []).includes("*");
}

/**
 * Throw FORBIDDEN when a non-`*` caller tries to strip the admin role from a
 * user who currently holds it (a delegated admin must not be able to demote a
 * full administrator).
 */
export function assertMayRemoveRoles({
  caller,
  currentRoleIds,
  nextRoleIds,
}: {
  caller: AuthUser | undefined;
  currentRoleIds: readonly string[];
  nextRoleIds: readonly string[];
}): void {
  if (isWildcardOrService(caller)) return;
  if (
    currentRoleIds.includes(ADMIN_ROLE_ID) &&
    !nextRoleIds.includes(ADMIN_ROLE_ID)
  ) {
    throw new ORPCError("FORBIDDEN", {
      message:
        "Only an administrator can take the Admin role away from somebody.",
    });
  }
}
