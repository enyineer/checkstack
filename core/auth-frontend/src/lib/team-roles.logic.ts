import {
  TEAM_ROLES,
  teamRoleSatisfies,
  type ObjectAccessAction,
  type TeamRole,
} from "@checkstack/common";

/** One team role as the pickers offer it: a name and a one-line explanation. */
export interface TeamRoleOption {
  role: TeamRole;
  label: string;
  /** One line: what a team holding this role can do on the object. */
  summary: string;
}

/**
 * The four team roles, lowest to highest, in the words every picker uses. The
 * same role means the same thing on a system, on a health check and on a
 * dashboard; on a system it also applies to everything attached to it.
 */
export const TEAM_ROLE_OPTIONS: readonly TeamRoleOption[] = [
  {
    role: "viewer",
    label: "Viewer",
    summary: "Can see it, but cannot change anything.",
  },
  {
    role: "responder",
    label: "Responder",
    summary:
      "Can act on it: acknowledge, respond to incidents, run and pause checks.",
  },
  {
    role: "editor",
    label: "Editor",
    summary: "Can change it: edit its configuration and delete it.",
  },
  {
    role: "owner",
    label: "Owner",
    summary:
      "Everything an Editor can do, and can share it with other teams.",
  },
];

const OPTION_BY_ROLE = new Map(TEAM_ROLE_OPTIONS.map((o) => [o.role, o]));

/** Display name of a role ("Responder"); an unknown relation is shown as-is. */
export function teamRoleLabel({ role }: { role: string }): string {
  return OPTION_BY_ROLE.get(role as TeamRole)?.label ?? role;
}

/** The one-line explanation of a role, or an empty string for an unknown one. */
export function teamRoleSummary({ role }: { role: string }): string {
  return OPTION_BY_ROLE.get(role as TeamRole)?.summary ?? "";
}

/**
 * The roles a picker offers. Owner is the right to SHARE with other teams, so it
 * is only offered to a caller who may share (an Owner of the object or an
 * administrator): everyone else could not hand out a role they do not hold, and
 * the backend rejects the write anyway. A role the row already holds is always
 * kept so a read-only row can still show what it is.
 */
export function offerableTeamRoles({
  canShare,
  current,
}: {
  canShare: boolean;
  current?: string;
}): TeamRoleOption[] {
  return TEAM_ROLE_OPTIONS.filter(
    (o) => o.role !== "owner" || canShare || o.role === current,
  );
}

/** Whether `role` can perform `action` (a role never satisfies an unknown relation). */
export function roleCan({
  role,
  action,
}: {
  role: string;
  action: ObjectAccessAction;
}): boolean {
  return teamRoleSatisfies({ role, action });
}

/** Rank of a role for sorting (higher = more access); unknown relations rank 0. */
export function teamRoleRank({ role }: { role: string }): number {
  const index = (TEAM_ROLES as readonly string[]).indexOf(role);
  return index + 1;
}

/** The highest of several roles, or undefined for none. */
export function highestTeamRole({
  roles,
}: {
  roles: readonly string[];
}): TeamRole | undefined {
  let best: TeamRole | undefined;
  for (const role of roles) {
    if (!(TEAM_ROLES as readonly string[]).includes(role)) continue;
    if (!best || teamRoleRank({ role }) > teamRoleRank({ role: best })) {
      best = role as TeamRole;
    }
  }
  return best;
}
