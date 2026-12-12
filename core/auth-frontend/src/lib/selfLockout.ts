/** One team's grant on a resource, as the access editor renders it. */
export interface TeamGrant {
  teamId: string;
  canManage: boolean;
  /** The team holds Owner (may share). Only read when `level` is "share". */
  canShare?: boolean;
}

/** Which authority the change would remove: change the object, or share it. */
export type LockoutLevel = "manage" | "share";

/**
 * Would revoking `teamId`'s edit grant strand the CALLER?
 *
 * True when the affected team is one of the caller's own, that team currently
 * holds Manage, no OTHER team of theirs also holds Manage, and they hold no
 * global teams-admin rule to undo it with. In that case removing the grant (or
 * downgrading it to read-only) is a one-way door: afterwards they can neither
 * change the resource nor restore the permission, and an administrator has to
 * grant it back.
 *
 * A global `auth.teams.manage` admin can always restore what they removed, so
 * they are never warned. Pure so the branching is unit-testable without React.
 */
export function isSelfRevokingChange({
  teamId,
  grants,
  myTeamIds,
  isGlobalTeamsAdmin,
  level = "manage",
}: {
  teamId: string;
  grants: readonly TeamGrant[];
  myTeamIds: ReadonlySet<string>;
  isGlobalTeamsAdmin: boolean;
  /**
   * `manage` (default): the change would remove the ability to change the
   * object. `share`: it would remove the Owner role, so nobody of mine could
   * restore other teams' access afterwards.
   */
  level?: LockoutLevel;
}): boolean {
  const holds = (g: TeamGrant): boolean =>
    level === "share" ? g.canShare === true : g.canManage;
  if (isGlobalTeamsAdmin) return false;
  if (!myTeamIds.has(teamId)) return false;

  const target = grants.find((g) => g.teamId === teamId);
  if (!target || !holds(target)) return false;

  // Another team of mine can still manage it - not a lockout.
  return !grants.some(
    (g) => holds(g) && g.teamId !== teamId && myTeamIds.has(g.teamId),
  );
}
