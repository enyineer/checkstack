import { teamRoleLabel } from "./team-roles.logic";

/** One team's role on a resource, as the ownership hook returns it. */
export interface OwnershipTeam {
  teamName: string;
  relation: string;
}

export interface OwnershipPhraseInput {
  /** `private`: only the listed teams may see it at all. */
  kind: "open" | "managed" | "readonly-grants" | "private";
  /** Teams that hold a grant, with the role each holds. */
  teams: readonly OwnershipTeam[];
}

export interface OwnershipPhrase {
  /** `owned`: a team actually holds the Owner role. */
  kind: "owned" | "looked-after" | "private";
  /** Short label for a badge or a header, e.g. "Looked after by Test (Editor)". */
  text: string;
  /** Just the team part, e.g. "Test (Editor)"; for a table cell. */
  teamsText: string;
}

const ROLE_RANK: Record<string, number> = {
  viewer: 0,
  responder: 1,
  editor: 2,
  owner: 3,
};

const sortedByRole = ({ teams }: { teams: readonly OwnershipTeam[] }) =>
  teams.toSorted(
    (a, b) =>
      (ROLE_RANK[b.relation] ?? -1) - (ROLE_RANK[a.relation] ?? -1) ||
      a.teamName.localeCompare(b.teamName),
  );

/**
 * How a resource's team access reads in a header, badge or table: "Owned by X"
 * ONLY for a team that holds the Owner role, otherwise "Looked after by X
 * (Editor)" naming the role it really holds, or "Private to X". Returns
 * undefined when there is nothing to say (no team grants, or only read-level
 * ones). The single source for the wording, so a header can never claim
 * ownership a team does not have.
 */
export function ownershipPhrase({
  ownership,
}: {
  ownership: OwnershipPhraseInput | undefined;
}): OwnershipPhrase | undefined {
  if (!ownership) return undefined;
  const { kind, teams } = ownership;
  if (kind === "open" || kind === "readonly-grants") return undefined;
  const ordered = sortedByRole({ teams });
  if (ordered.length === 0) return undefined;
  if (kind === "private") {
    const names = ordered.map((t) => t.teamName).join(", ");
    return { kind: "private", text: `Private to ${names}`, teamsText: names };
  }
  const owners = ordered.filter((t) => t.relation === "owner");
  if (owners.length > 0) {
    const names = owners.map((t) => t.teamName).join(", ");
    return { kind: "owned", text: `Owned by ${names}`, teamsText: names };
  }
  const teamsText = ordered
    .filter((t) => (ROLE_RANK[t.relation] ?? -1) >= (ROLE_RANK.editor ?? 2))
    .map((t) => `${t.teamName} (${teamRoleLabel({ role: t.relation })})`)
    .join(", ");
  if (teamsText === "") return undefined;
  return {
    kind: "looked-after",
    text: `Looked after by ${teamsText}`,
    teamsText,
  };
}
