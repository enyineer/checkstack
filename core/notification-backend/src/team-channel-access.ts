import { isRuleGranted } from "@checkstack/common";
import { notificationAccess } from "@checkstack/notification-common";

/** Who is asking to read or change a team's channels and follows. */
export type TeamChannelCaller =
  | { kind: "service" }
  | { kind: "user"; userId: string; accessRules: readonly string[] }
  | { kind: "other" };

/** The verdict on one (caller, team). */
export type TeamChannelVerdict = "allowed" | "forbidden" | "team-not-found";

/**
 * Who may manage a team's channels and follows: a service, a holder of the
 * notification admin rule, or a CURRENT manager of the team. Plain members,
 * applications and anonymous callers may not. An unknown team is reported as
 * such (after the caller passed), so nothing leaks about which teams exist to
 * someone who could not manage them anyway.
 *
 * Pure: `isManager` and `teamExists` are looked up by the caller (auth
 * `isManagerOfTeam`). The behavioural test pins every principal kind.
 */
export function canManageTeamChannels({
  caller,
  isManager,
  teamExists,
}: {
  caller: TeamChannelCaller;
  isManager: boolean;
  teamExists: boolean;
}): TeamChannelVerdict {
  if (caller.kind === "other") return "forbidden";
  const privileged =
    caller.kind === "service" ||
    isRuleGranted({
      granted: caller.accessRules,
      rule: notificationAccess.admin.qualifiedId,
    });
  if (!privileged && !isManager) return "forbidden";
  return teamExists ? "allowed" : "team-not-found";
}

/**
 * Who may SEE a team's channels and follows (read-only): everyone who may
 * manage them, plus every current member of the team. Applications and
 * anonymous callers may not. Pure, pinned per principal kind by the
 * behavioural test like {@link canManageTeamChannels}.
 */
export function canViewTeamChannels({
  caller,
  isManager,
  isMember,
  teamExists,
}: {
  caller: TeamChannelCaller;
  isManager: boolean;
  isMember: boolean;
  teamExists: boolean;
}): TeamChannelVerdict {
  const managed = canManageTeamChannels({ caller, isManager, teamExists });
  if (managed !== "forbidden") return managed;
  if (caller.kind !== "user" || !isMember) return "forbidden";
  return teamExists ? "allowed" : "team-not-found";
}

/** Map an RPC context user onto a {@link TeamChannelCaller}. */
export function teamChannelCallerOf(
  user:
    | { type: "service" }
    | { type: "user"; id: string; accessRules?: readonly string[] }
    | { type: string }
    | undefined,
): TeamChannelCaller {
  if (!user) return { kind: "other" };
  if (user.type === "service") return { kind: "service" };
  if (user.type === "user" && "id" in user && typeof user.id === "string") {
    const rules = "accessRules" in user ? user.accessRules : undefined;
    return { kind: "user", userId: user.id, accessRules: rules ?? [] };
  }
  return { kind: "other" };
}
