import { highestTeamRole, teamRoleRank } from "./team-roles.logic";

/** One grant a team holds, as `auth.listSubjectRelations` returns it. */
export interface TeamGrantRow {
  objectType: string;
  objectId: string;
  relation: string;
}

/** One system (or other parent) the team looks after. */
export interface TeamSystemRow {
  objectType: string;
  objectId: string;
  name: string;
  role: string;
}

/** Direct grants on one non-system resource type. */
export interface TeamOtherGroup {
  resourceType: string;
  label: string;
  grants: Array<{ objectId: string; name: string; role: string }>;
}

/** One "Also covers" entry. */
export interface CoverageItem {
  resourceType: string;
  count: number;
  /** "12 incidents", "1 health check". */
  text: string;
}

interface Noun {
  singular: string;
  plural: string;
}

/**
 * Plural nouns for the kinds that follow a system, in the order the page lists
 * them. Keyed by the qualified resource type the inheritance edges register.
 */
const COVERAGE_NOUNS: ReadonlyArray<readonly [string, Noun]> = [
  ["incident.incident", { singular: "incident", plural: "incidents" }],
  [
    "maintenance.maintenance",
    { singular: "maintenance", plural: "maintenances" },
  ],
  [
    "healthcheck.healthcheck",
    { singular: "health check", plural: "health checks" },
  ],
  ["slo.slo", { singular: "SLO", plural: "SLOs" }],
  ["logstream.stream", { singular: "log stream", plural: "log streams" }],
  [
    "metricstream.stream",
    { singular: "metric stream", plural: "metric streams" },
  ],
  [
    "tracestream.stream",
    { singular: "trace stream", plural: "trace streams" },
  ],
  ["dashboards.dashboard", { singular: "dashboard", plural: "dashboards" }],
  [
    "statuspage.page",
    { singular: "status page", plural: "status pages" },
  ],
  [
    "dependency.dependency",
    { singular: "dependency", plural: "dependencies" },
  ],
];

const NOUN_BY_TYPE = new Map(COVERAGE_NOUNS);
const ORDER_BY_TYPE = new Map(
  COVERAGE_NOUNS.map(([type], index) => [type, index]),
);

function nounFor({
  resourceType,
  fallbackLabel,
}: {
  resourceType: string;
  fallbackLabel?: string;
}): Noun {
  const known = NOUN_BY_TYPE.get(resourceType);
  if (known) return known;
  const base = (fallbackLabel ?? resourceType.split(".").at(-1) ?? resourceType)
    .toLowerCase()
    .replaceAll("-", " ");
  return { singular: base, plural: `${base}s` };
}

/**
 * Split a team's grants into the parents it looks after (systems) and the rest
 * (direct grants on automations, global dashboards, secrets ...). `parentTypes`
 * come from `auth.getTeamCoverage`, so the platform never hard-codes "system".
 */
export function splitTeamGrants({
  grants,
  parentTypes,
}: {
  grants: readonly TeamGrantRow[];
  parentTypes: readonly string[];
}): { parents: TeamGrantRow[]; other: TeamGrantRow[] } {
  const parentSet = new Set(parentTypes);
  const parents: TeamGrantRow[] = [];
  const other: TeamGrantRow[] = [];
  for (const grant of grants) {
    (parentSet.has(grant.objectType) ? parents : other).push(grant);
  }
  return { parents, other };
}

/** System rows with display names: highest role first, then by name. */
export function buildSystemRows({
  grants,
  names,
}: {
  grants: readonly TeamGrantRow[];
  names: Readonly<Record<string, string>>;
}): TeamSystemRow[] {
  return grants
    .map((g) => ({
      objectType: g.objectType,
      objectId: g.objectId,
      name: names[g.objectId] ?? g.objectId,
      role: g.relation,
    }))
    .toSorted(
      (a, b) =>
        teamRoleRank({ role: b.role }) - teamRoleRank({ role: a.role }) ||
        a.name.localeCompare(b.name),
    );
}

/** Direct grants on non-system resources, grouped by type and named. */
export function buildOtherGroups({
  grants,
  namesByType,
  labelFor,
}: {
  grants: readonly TeamGrantRow[];
  namesByType: Readonly<Record<string, Readonly<Record<string, string>>>>;
  labelFor: (resourceType: string) => string;
}): TeamOtherGroup[] {
  const byType = new Map<string, TeamOtherGroup>();
  for (const grant of grants) {
    const group = byType.get(grant.objectType) ?? {
      resourceType: grant.objectType,
      label: labelFor(grant.objectType),
      grants: [],
    };
    group.grants.push({
      objectId: grant.objectId,
      name: namesByType[grant.objectType]?.[grant.objectId] ?? grant.objectId,
      role: grant.relation,
    });
    byType.set(grant.objectType, group);
  }
  return [...byType.values()]
    .map((g) => ({
      ...g,
      grants: g.grants.toSorted((a, b) => a.name.localeCompare(b.name)),
    }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
}

/** "Also covers" entries in the fixed order (incidents first), with counts. */
export function buildCoverageItems({
  covers,
  labelFor,
}: {
  covers: ReadonlyArray<{ resourceType: string; count: number }>;
  labelFor?: (resourceType: string) => string | undefined;
}): CoverageItem[] {
  return covers
    .filter((c) => c.count > 0)
    .map((c) => {
      const noun = nounFor({
        resourceType: c.resourceType,
        fallbackLabel: labelFor?.(c.resourceType),
      });
      return {
        resourceType: c.resourceType,
        count: c.count,
        text: `${c.count} ${c.count === 1 ? noun.singular : noun.plural}`,
      };
    })
    .toSorted(
      (a, b) =>
        (ORDER_BY_TYPE.get(a.resourceType) ?? 999) -
          (ORDER_BY_TYPE.get(b.resourceType) ?? 999) ||
        a.resourceType.localeCompare(b.resourceType),
    );
}

/** The team's highest role over all of its systems, for a one-line summary. */
export function topSystemRole({
  systems,
}: {
  systems: readonly TeamSystemRow[];
}): string | undefined {
  return highestTeamRole({ roles: systems.map((s) => s.role) });
}

/** "This team looks after 3 systems." / the empty-state sentence. */
export function systemsSummary({ count }: { count: number }): string {
  if (count === 0) {
    return "This team does not look after any system yet. Add a system and pick the role the team should hold on it.";
  }
  return `This team looks after ${count} ${count === 1 ? "system" : "systems"}. Everything attached to them follows the role below.`;
}
