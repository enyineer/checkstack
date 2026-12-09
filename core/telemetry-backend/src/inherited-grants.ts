/**
 * Fold the team roles a stream INHERITS from its linked systems into the roles
 * the promoted-source grant backfill copies onto a source.
 *
 * A stream's effective team access is its direct grants PLUS what the systems it
 * is linked to give a team (a `configuration` child: any linked system reads it,
 * every linked system is needed to change it). Copying only the direct grants
 * would lock a team-scoped user whose access is purely inherited out of the
 * migrated source, so the backfill folds the inherited roles in here.
 *
 * Pure: no IO, so the decision is unit-testable.
 */

export type TeamRole = "viewer" | "responder" | "editor" | "owner";

/** The roles the backfill writes (an `owner` grant is only written directly). */
export type InheritedRole = "viewer" | "responder" | "editor";

export interface RoleGrant {
  teamId: string;
  relation: TeamRole;
}

const RANK: Record<InheritedRole, number> = {
  viewer: 0,
  responder: 1,
  editor: 2,
};

/** A system `owner` counts as `editor` on the inheriting child. */
function asInherited(relation: TeamRole): InheritedRole {
  return relation === "owner" ? "editor" : relation;
}

/**
 * The roles a stream inherits, per team: a team that holds a role on EVERY
 * linked system gets the LOWEST of them (changing the stream needs the Editor
 * role on all of them), a team that holds a role on only SOME of them gets
 * `viewer` (any linked system is enough to read it).
 */
export function inheritedRoles({
  perSystem,
}: {
  /** One entry per linked system: the team grants on that system. */
  perSystem: RoleGrant[][];
}): Map<string, InheritedRole> {
  const result = new Map<string, InheritedRole>();
  if (perSystem.length === 0) return result;
  const teamIds = new Set(
    perSystem.flatMap((grants) => grants.map((g) => g.teamId)),
  );
  for (const teamId of teamIds) {
    const roles: InheritedRole[] = [];
    for (const grants of perSystem) {
      const best = grants
        .filter((g) => g.teamId === teamId)
        .map((g) => asInherited(g.relation))
        .toSorted((a, b) => RANK[b] - RANK[a])[0];
      if (best) roles.push(best);
    }
    if (roles.length === perSystem.length) {
      result.set(
        teamId,
        roles.toSorted((a, b) => RANK[a] - RANK[b])[0]!,
      );
    } else {
      result.set(teamId, "viewer");
    }
  }
  return result;
}

/**
 * Merge direct stream grants with inherited ones: the higher role wins per
 * team, and a direct `owner` is kept as `owner`.
 */
export function mergeStreamRoles({
  direct,
  inherited,
}: {
  direct: RoleGrant[];
  inherited: Map<string, InheritedRole>;
}): RoleGrant[] {
  const merged = new Map<string, TeamRole>();
  for (const grant of direct) merged.set(grant.teamId, grant.relation);
  for (const [teamId, role] of inherited) {
    const current = merged.get(teamId);
    if (current === undefined) {
      merged.set(teamId, role);
      continue;
    }
    if (current === "owner") continue;
    if (RANK[role] > RANK[current]) merged.set(teamId, role);
  }
  return [...merged].map(([teamId, relation]) => ({ teamId, relation }));
}
