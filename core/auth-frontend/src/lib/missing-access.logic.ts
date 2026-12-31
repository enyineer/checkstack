import { roleCan, teamRoleLabel } from "./team-roles.logic";

/** What the viewer is missing the right to do. */
export type MissingAccessAction = "edit" | "operate" | "share";

/** A team with a role on the object (directly or through a system). */
export interface AccessTeam {
  /** The team's id, when known: used to leave out the viewer's own teams. */
  teamId?: string;
  teamName: string;
  role: string;
  /** "System Checkout" when the role comes through a parent system. */
  via?: string;
}

const NEEDED_ROLE: Record<MissingAccessAction, string> = {
  edit: "editor",
  operate: "responder",
  share: "owner",
};

const NEEDED_ACTION: Record<MissingAccessAction, "manage" | "operate" | "share"> =
  {
    edit: "manage",
    operate: "operate",
    share: "share",
  };

const VERB: Record<MissingAccessAction, string> = {
  edit: "edit it",
  operate: "act on it",
  share: "share it",
};

/** "Payments", "Payments and SRE", "Payments, SRE and Core". */
function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function teamsPhrase(teams: readonly AccessTeam[]): string {
  const names = [...new Set(teams.map((t) => t.teamName))];
  const vias = [...new Set(teams.map((t) => t.via).filter(Boolean))];
  const label = `${names.length === 1 ? "team" : "teams"} ${joinNames(names)}`;
  return vias.length === 1 ? `${label} (via ${vias[0]})` : label;
}

/**
 * The honest one-liner for a page or section that is read-only (or hidden) for
 * lack of access: what the viewer CAN do, what role they would need, and who to
 * ask. Example: "You can view this system but not edit it (needs the Editor
 * role): ask an Owner of team Payments."
 *
 * Who to ask, in order: an Owner of a team on the object (an Owner may share it
 * with anyone), else a member of a team that already holds the needed role, else
 * an administrator. The team list may be empty when the viewer is not allowed to
 * see the grants; the text then points at an administrator.
 *
 * The viewer's own teams (`viewerTeamIds`) are never suggested: whatever such a
 * team may do, the viewer may do too, so it evidently is not enough (e.g. a team
 * with Editor on one of two systems a health check runs on cannot edit the
 * check, which needs the role on every system).
 */
export function describeMissingAccess({
  subject,
  canView = true,
  action,
  teams: allTeams,
  viewerTeamIds,
}: {
  /** "this system", "this incident". */
  subject: string;
  /** Whether the viewer can see the object at all. Defaults to true. */
  canView?: boolean;
  action: MissingAccessAction;
  teams: readonly AccessTeam[];
  /** Ids of the teams the viewer belongs to; they are never suggested. */
  viewerTeamIds?: readonly string[];
}): string {
  const needed = teamRoleLabel({ role: NEEDED_ROLE[action] });
  const head = canView
    ? `You can view ${subject} but not ${VERB[action]} (needs the ${needed} role)`
    : `You do not have access to ${subject}`;
  return `${head}: ask ${whoToAsk({ action, teams: allTeams, viewerTeamIds })}.`;
}

/**
 * Who can give the viewer access: an Owner of a team on the object, else a
 * member of a team that already holds the needed role, else an administrator
 * ("an Owner of team Payments", "an administrator"). The viewer's own teams
 * are never suggested.
 */
export function whoToAsk({
  action,
  teams: allTeams,
  viewerTeamIds,
}: {
  action: MissingAccessAction;
  teams: readonly AccessTeam[];
  viewerTeamIds?: readonly string[];
}): string {
  const own = new Set(viewerTeamIds);
  const teams = allTeams.filter(
    (t) => t.teamId === undefined || !own.has(t.teamId),
  );
  const owners = teams.filter((t) => roleCan({ role: t.role, action: "share" }));
  if (owners.length > 0) return `an Owner of ${teamsPhrase(owners)}`;
  const doers = teams.filter((t) =>
    roleCan({ role: t.role, action: NEEDED_ACTION[action] }),
  );
  if (doers.length > 0) {
    return `a member of ${teamsPhrase(doers)}, or an administrator`;
  }
  return "an administrator";
}

/** Merge direct teams with the teams reached through parent systems. */
export function collectAccessTeams({
  direct,
  inherited,
}: {
  direct: ReadonlyArray<{ teamId?: string; teamName: string; relation: string }>;
  inherited: ReadonlyArray<{
    teamId?: string;
    teamName: string;
    role: string;
    parentName: string;
    parentLabel?: string;
  }>;
}): AccessTeam[] {
  return [
    ...direct.map((d) => ({
      ...(d.teamId === undefined ? {} : { teamId: d.teamId }),
      teamName: d.teamName,
      role: d.relation,
    })),
    ...inherited.map((i) => ({
      ...(i.teamId === undefined ? {} : { teamId: i.teamId }),
      teamName: i.teamName,
      role: i.role,
      via: `${i.parentLabel ?? "System"} ${i.parentName}`,
    })),
  ];
}
