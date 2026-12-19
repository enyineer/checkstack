/** A team and the signed-in person's role in it (read-only). */
export interface YourTeam {
  id: string;
  name: string;
  role: "manager" | "member";
}

interface TeamRef {
  id: string;
  name: string;
}

/**
 * PURE: merge the teams the person belongs to with the teams they manage into
 * one list. A manager role wins when both apply; managers who are not members
 * are included. Sorted by name so the list is stable.
 */
export function buildYourTeams({
  teams,
  managedTeams,
}: {
  teams: readonly TeamRef[];
  managedTeams: readonly TeamRef[];
}): YourTeam[] {
  const byId = new Map<string, YourTeam>();
  for (const team of teams) {
    byId.set(team.id, { id: team.id, name: team.name, role: "member" });
  }
  for (const team of managedTeams) {
    byId.set(team.id, { id: team.id, name: team.name, role: "manager" });
  }
  return [...byId.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

/** The role as shown to the person. */
export function yourTeamRoleLabel({
  role,
}: {
  role: YourTeam["role"];
}): string {
  return role === "manager" ? "Manager" : "Member";
}

/**
 * PURE: the teams whose page sections (the team's channels and follows) are
 * shown under "Your teams". A manager opens the team's page under Teams and
 * access instead; a plain member cannot open that page, so this is the only
 * place they see the team's channels and follows (read-only).
 */
export function memberOnlyTeams({
  teams,
}: {
  teams: readonly YourTeam[];
}): YourTeam[] {
  return teams.filter((team) => team.role === "member");
}
