import {
  filterIdsByReadScope,
  isRuleGranted,
  type ReadScope,
} from "@checkstack/common";
import { authAccess } from "@checkstack/auth-common";

/** Who is writing: a trusted service, a signed-in user, or anyone else. */
export type AttachCaller =
  | { kind: "service" }
  | { kind: "user"; userId: string; accessRules: readonly string[] }
  | { kind: "other" };

/** Map an RPC context user onto an {@link AttachCaller}. */
export function attachCallerOf(
  user:
    | { type: "service" }
    | { type: "user"; id: string; accessRules?: readonly string[] }
    | { type: string }
    | undefined,
): AttachCaller {
  if (!user) return { kind: "other" };
  if (user.type === "service") return { kind: "service" };
  if (user.type === "user" && "id" in user && typeof user.id === "string") {
    const rules = "accessRules" in user ? user.accessRules : undefined;
    return { kind: "user", userId: user.id, accessRules: rules ?? [] };
  }
  return { kind: "other" };
}

/**
 * Of `ids`, the ones the caller may NOT read, given the read scope they hold
 * on that resource type. The handler of every write that REFERENCES a schedule
 * or policy (attach, policy levels) refuses when this is not empty: managing
 * the system or the policy must not let you point it at, or learn about,
 * something you cannot see. Pure; pinned per principal kind by
 * `attach-access.test.ts`.
 */
export function unreadableIds({
  scope,
  ids,
}: {
  scope: ReadScope;
  ids: readonly string[];
}): string[] {
  const readable = new Set(filterIdsByReadScope({ scope, ids }));
  return [...new Set(ids)].filter((id) => !readable.has(id));
}

export type TeamVerdict = "allowed" | "forbidden" | "team-not-found";

/**
 * May the caller attach schedules to this team: a service, a holder of the
 * global team-management rule, or a CURRENT manager of the team. A plain
 * member may not (the attachment decides who gets paged for the team's
 * systems). Applications and anonymous callers may not.
 */
export function canAttachToTeam({
  caller,
  isManager,
  teamExists,
}: {
  caller: AttachCaller;
  isManager: boolean;
  teamExists: boolean;
}): TeamVerdict {
  if (caller.kind === "other") return "forbidden";
  const privileged =
    caller.kind === "service" ||
    isRuleGranted({
      granted: caller.accessRules,
      rule: authAccess.teams.manage.qualifiedId,
    });
  if (!privileged && !isManager) return "forbidden";
  return teamExists ? "allowed" : "team-not-found";
}

/**
 * May the caller name this team as an escalation target: a service, a holder
 * of the global team-read rule, or a member (or manager) of the team.
 */
export function canTargetTeam({
  caller,
  isMember,
  teamExists,
}: {
  caller: AttachCaller;
  isMember: boolean;
  teamExists: boolean;
}): TeamVerdict {
  if (caller.kind === "other") return "forbidden";
  const privileged =
    caller.kind === "service" ||
    isRuleGranted({
      granted: caller.accessRules,
      rule: authAccess.teams.read.qualifiedId,
    }) ||
    isRuleGranted({
      granted: caller.accessRules,
      rule: authAccess.teams.manage.qualifiedId,
    });
  if (!privileged && !isMember) return "forbidden";
  return teamExists ? "allowed" : "team-not-found";
}

/**
 * May the caller name this user as an escalation target. The user directory is
 * the same boundary as the picker's: a service, a holder of the global users
 * read / manage or team manage rule, or a manager of at least one team (the
 * team directory search) may target any user; everyone else only themselves.
 * Mirrors `auth.searchUsers`, so the editor never offers someone the save
 * refuses. Pure; pinned per principal kind by `attach-access.test.ts`.
 */
export function canTargetUser({
  caller,
  targetUserId,
  managesAnyTeam,
}: {
  caller: AttachCaller;
  targetUserId: string;
  managesAnyTeam: boolean;
}): boolean {
  if (caller.kind === "other") return false;
  if (caller.kind === "service") return true;
  if (caller.userId === targetUserId) return true;
  if (managesAnyTeam) return true;
  return [
    authAccess.users.read,
    authAccess.users.manage,
    authAccess.teams.manage,
  ].some((rule) =>
    isRuleGranted({ granted: caller.accessRules, rule: rule.qualifiedId }),
  );
}

/**
 * A who-is-on-call answer is gated on READ of the SYSTEM (or group), not of the
 * schedule or policy it came from: a team may have marked its schedule private.
 * The people on call are the answer to "who answers for this system", so they
 * stay; the schedule and policy (their ids and names) are shown only to a
 * caller who can read them. Pure; pinned per principal kind by
 * `attach-access.test.ts` and applied by every who-is-on-call handler.
 */
export function keepReadableSources<
  T extends {
    schedule: { id: string } | null;
    policy: { id: string } | null;
  },
>({
  result,
  scheduleScope,
  policyScope,
}: {
  result: T;
  scheduleScope: ReadScope;
  policyScope: ReadScope;
}): T {
  const scheduleHidden =
    result.schedule !== null &&
    unreadableIds({ scope: scheduleScope, ids: [result.schedule.id] }).length >
      0;
  const policyHidden =
    result.policy !== null &&
    unreadableIds({ scope: policyScope, ids: [result.policy.id] }).length > 0;
  if (!scheduleHidden && !policyHidden) return result;
  return {
    ...result,
    schedule: scheduleHidden ? null : result.schedule,
    policy: policyHidden ? null : result.policy,
  };
}
