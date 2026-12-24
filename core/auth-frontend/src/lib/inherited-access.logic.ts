import type { InheritanceKind } from "@checkstack/common";
import { teamRoleLabel, teamRoleRank } from "./team-roles.logic";

/** A parent (system) a child object is attached to. */
export interface ParentRef {
  id: string;
  name: string;
}

/**
 * How a child object (incident, check, SLO, stream, dashboard, status page)
 * follows its parent systems. Passed by the owning plugin to the shared access
 * surfaces; the platform never learns the parent type on its own.
 */
export interface InheritedFrom {
  /** Qualified type of the parent, e.g. "catalog.system". */
  parentType: string;
  /** Ids of the parents the child is attached to (names are resolved here). */
  parentIds: readonly string[];
  /** The edge kind: which of the any/all rules applies when changing it. */
  kind: InheritanceKind;
  /** Noun for the parent in badge text. Defaults to "System". */
  parentLabel?: string;
}

/** One team's role on an object, as `auth.listObjectRelations*` returns it. */
export interface TeamRelation {
  teamId: string;
  teamName: string;
  relation: string;
}

/** What `auth.listObjectRelationsBulk` returns for one parent. */
export interface ParentRelations {
  objectId: string;
  teams: TeamRelation[];
  isPublic: boolean;
}

/** One "this access comes from a system" line. */
export interface InheritedLine {
  parentId: string;
  parentName: string;
  teamId: string;
  teamName: string;
  role: string;
  /** "Payments (Responder), through Checkout". */
  text: string;
}

/** Label for a parent whose name the viewer may not read. */
export const HIDDEN_PARENT_NAME = "a system you cannot see";

/** Pair parent ids with resolved names (unresolved ids get a neutral label). */
export function toParentRefs({
  parentIds,
  names,
}: {
  parentIds: readonly string[];
  names: Readonly<Record<string, string>>;
}): ParentRef[] {
  return [...new Set(parentIds)].map((id) => ({
    id,
    name: names[id] ?? HIDDEN_PARENT_NAME,
  }));
}

/** The text of one inherited line: `Payments (Responder), through Checkout`. */
export function inheritedLineText({
  parentName,
  teamName,
  role,
}: {
  /** The parent's noun (kept for callers; the line reads best without it). */
  parentLabel?: string;
  parentName: string;
  teamName: string;
  role: string;
}): string {
  return `${teamName} (${teamRoleLabel({ role })}), through ${parentName}`;
}

/**
 * The access a child object has through its parents, one line per
 * (parent, team). A team that also holds a DIRECT role on the child is left out:
 * that grant is the direct one and the badge only shows access that is
 * inherited rather than granted on the child itself. Sorted by parent name, then
 * highest role first, then team name, so the badge text is stable.
 */
export function buildInheritedLines({
  parents,
  parentRelations,
  directTeamIds = [],
  parentLabel = "System",
}: {
  parents: readonly ParentRef[];
  parentRelations: readonly ParentRelations[];
  directTeamIds?: readonly string[];
  parentLabel?: string;
}): InheritedLine[] {
  const direct = new Set(directTeamIds);
  const relationsById = new Map(parentRelations.map((r) => [r.objectId, r]));
  const lines: InheritedLine[] = [];
  for (const parent of parents) {
    const relations = relationsById.get(parent.id);
    if (!relations) continue;
    for (const team of relations.teams) {
      if (direct.has(team.teamId)) continue;
      lines.push({
        parentId: parent.id,
        parentName: parent.name,
        teamId: team.teamId,
        teamName: team.teamName,
        role: team.relation,
        text: inheritedLineText({
          parentLabel,
          parentName: parent.name,
          teamName: team.teamName,
          role: team.relation,
        }),
      });
    }
  }
  return lines.toSorted(
    (a, b) =>
      a.parentName.localeCompare(b.parentName) ||
      teamRoleRank({ role: b.role }) - teamRoleRank({ role: a.role }) ||
      a.teamName.localeCompare(b.teamName),
  );
}

/** One line per system: "Through postgres-primary: Platform (Owner)". */
export function inheritedSummaries({ lines }: { lines: readonly InheritedLine[] }): string[] {
  return [...Map.groupBy(lines, (line) => line.parentId).values()].map(
    (group) =>
      `Through ${group[0]!.parentName}: ${group
        .map((line) => `${line.teamName} (${teamRoleLabel({ role: line.role })})`)
        .join(", ")}`,
  );
}

/**
 * Whether the child is private because of its parents: it has at least one
 * parent and every parent carries the privacy marker (the platform rule).
 * Parents whose relations were not returned count as not private (fail open for
 * the label only; the backend decides the real access).
 */
export function isPrivateThroughParents({
  parents,
  parentRelations,
}: {
  parents: readonly ParentRef[];
  parentRelations: readonly ParentRelations[];
}): boolean {
  if (parents.length === 0) return false;
  const byId = new Map(parentRelations.map((r) => [r.objectId, r]));
  return parents.every((p) => byId.get(p.id)?.isPublic === false);
}

/**
 * The any/all rule, in one sentence, for something attached to one or more
 * systems. `operational` records (incidents, maintenances) follow any one
 * system; `configuration` (checks, SLOs, streams, dashboards, status pages)
 * is readable through any system but needs a role on every system to change.
 */
export function inheritanceRuleText({
  kind,
  parentCount,
  parentLabel = "system",
}: {
  kind: InheritanceKind;
  parentCount: number;
  parentLabel?: string;
}): string {
  if (parentCount <= 1) {
    return `It follows the teams of the ${parentLabel} it is attached to, with the same role.`;
  }
  return kind === "operational"
    ? `It is attached to ${parentCount} ${parentLabel}s. A role on any one of them is enough to read, respond to and change it.`
    : `It is attached to ${parentCount} ${parentLabel}s. A role on any one of them lets a team read it; changing it needs a role on every one of them.`;
}

/** One-sentence rule used on the system's own Access section. */
export function attachedThingsRuleText({
  kind,
}: {
  kind?: InheritanceKind;
} = {}): string {
  const base =
    "Everything attached to this system (incidents, maintenances, health checks, SLOs, streams, dashboards, status pages and dependencies) follows the teams listed here, with the same role.";
  if (kind === "operational") {
    return `${base} Incidents and maintenances for several systems follow any one of them.`;
  }
  return `${base} Something attached to several systems can be read through any one of them, and changed only by a team that holds the Editor role on every one.`;
}
