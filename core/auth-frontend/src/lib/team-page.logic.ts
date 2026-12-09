import { highestTeamRole, teamRoleRank } from "./team-roles.logic";
import { grantName, lowerLabel } from "./grant-label.logic";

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
  /** The system no longer exists; the grant can only be removed. */
  deleted: boolean;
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

/** What `auth.getResourceKinds` says about a resource type's name. */
export interface KindNames {
  label: string;
  labelPlural?: string;
}

/**
 * The order the "Also covers" list shows kinds in (incidents first). Only an
 * ORDER: the names come from the resource kinds the owning plugins declare, so
 * a new kind needs no entry here (it sorts after these, by type).
 */
const COVERAGE_ORDER: readonly string[] = [
  "incident.incident",
  "maintenance.maintenance",
  "healthcheck.healthcheck",
  "slo.slo",
  "logstream.stream",
  "metricstream.stream",
  "tracestream.stream",
  "dashboards.dashboard",
  "statuspage.page",
  "dependency.dependency",
];
const ORDER_BY_TYPE = new Map(COVERAGE_ORDER.map((type, index) => [type, index]));

function nounFor({
  resourceType,
  kind,
}: {
  resourceType: string;
  kind?: KindNames;
}): Noun {
  if (kind) {
    return {
      singular: lowerLabel({ label: kind.label }),
      plural: lowerLabel({ label: kind.labelPlural ?? `${kind.label}s` }),
    };
  }
  const base = (resourceType.split(".").at(-1) ?? resourceType)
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
  missing = [],
  loaded = true,
  typeLabel = "System",
}: {
  grants: readonly TeamGrantRow[];
  names: Readonly<Record<string, string>>;
  /** Ids the owning plugin confirmed no longer exist. */
  missing?: readonly string[];
  /** The name lookup has answered. */
  loaded?: boolean;
  /** Singular label of the parent type, from `auth.getResourceKinds`. */
  typeLabel?: string;
}): TeamSystemRow[] {
  const missingSet = new Set(missing);
  return grants
    .map((g) => {
      const named = grantName({
        objectId: g.objectId,
        names,
        missing: missingSet,
        loaded,
        typeLabel,
      });
      return {
        objectType: g.objectType,
        objectId: g.objectId,
        name: named.text,
        role: g.relation,
        deleted: named.deleted,
      };
    })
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
  missingByType = {},
  labelFor,
}: {
  grants: readonly TeamGrantRow[];
  namesByType: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Ids the owning plugin confirmed no longer exist, by type. */
  missingByType?: Readonly<Record<string, readonly string[]>>;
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
      name: grantName({
        objectId: grant.objectId,
        names: namesByType[grant.objectType] ?? {},
        missing: new Set(missingByType[grant.objectType]),
        loaded: true,
        typeLabel: labelFor(grant.objectType),
      }).text,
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
  kindOf,
}: {
  covers: ReadonlyArray<{ resourceType: string; count: number }>;
  kindOf?: (resourceType: string) => KindNames | undefined;
}): CoverageItem[] {
  return covers
    .filter((c) => c.count > 0)
    .map((c) => {
      const noun = nounFor({
        resourceType: c.resourceType,
        kind: kindOf?.(c.resourceType),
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
