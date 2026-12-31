import { normalizeGroupRef } from "@checkstack/backstage-common";

/** One line of the "Teams of Backstage groups" list, as it is being edited. */
export interface GroupTeamRow {
  /** Stable while the list is open, never stored. */
  key: string;
  group: string;
  teamId: string | null;
}

/** What a line still needs before the form can be saved. */
export interface GroupTeamProblem {
  group?: string;
  team?: string;
}

/** The stored settings as editable lines. */
export function rowsOf({ value }: { value: Record<string, string> | undefined }): GroupTeamRow[] {
  return Object.entries(value ?? {}).map(([group, teamId], index) => ({
    key: `stored-${index}`,
    group,
    teamId: teamId === "" ? null : teamId,
  }));
}

/** What is stored: the finished lines, or nothing when there is none. */
export function valueOf({
  rows,
}: {
  rows: readonly GroupTeamRow[];
}): Record<string, string> | undefined {
  const entries = rows.flatMap(({ group, teamId }) =>
    group.trim() === "" || teamId === null
      ? []
      : [[normalizeGroupRef({ ref: group }), teamId] as const],
  );
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

/** The problems of every line, in order; an empty object is a finished line. */
export function rowProblems({ rows }: { rows: readonly GroupTeamRow[] }): GroupTeamProblem[] {
  const seen = new Set<string>();
  return rows.map(({ group, teamId }) => {
    const ref = normalizeGroupRef({ ref: group });
    const twice = ref !== "" && seen.has(ref);
    seen.add(ref);
    return {
      ...(ref === "" ? { group: "Enter a Backstage group." } : {}),
      ...(twice ? { group: "This group is already in the list." } : {}),
      ...(teamId === null ? { team: "Choose a team." } : {}),
    };
  });
}

/**
 * How a stored team reads when it is not among the teams the person can see.
 * Someone typed a name where an id belongs in earlier versions, so the stored
 * text is shown when a person can read it; a bare id is never shown.
 */
export function missingTeamName({
  stored,
  seesAllTeams,
}: {
  stored: string;
  seesAllTeams: boolean;
}): string {
  if (!seesAllTeams) return "A team you cannot see";
  const isId = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(stored);
  return isId ? "Team not found (it may be deleted)" : `Team not found: ${stored}`;
}
