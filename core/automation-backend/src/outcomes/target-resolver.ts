/**
 * Pure target resolution: turn a `Target` into the systems it selects, the
 * environment slices instance matching stays within, and a per-dimension
 * explanation. Used by `previewTarget` now and by the dispatch gate later.
 *
 * Semantics (see plans/automation-ux/OUTCOMES-DESIGN.md, "Targets"):
 *
 *   1. Include set = systems ∪ members(groups) ∪ systemsOf(teams).
 *   2. Environments are a SCOPE, not a union: alone they select the systems
 *      linked to them; with another include dimension they intersect.
 *   3. `exclude.systems|groups|teams` subtract systems; `exclude.environments`
 *      drops those environment slices (it does not remove systems).
 *   4. Only the dimensions the outcome declares are accepted; a dimension
 *      without a registered provider is an issue too. Such a part contributes
 *      nothing. A target with issues must never be used to fire.
 *   5. With a `reader`, systems it cannot read are moved to `hiddenSystemIds`
 *      and do not count. Without a systems provider nothing is readable (fail
 *      closed).
 *
 * Nothing is materialized or cached across calls: every call reads through
 * the providers, so the answer is the same on every pod.
 */
import {
  isBuiltinTargetDimension,
  selectionDimensions,
  selectionIds,
  type Target,
  type TargetDimension,
  type TargetDimensionRole,
  type TargetIssue,
  type TargetOption,
  type TargetSelection,
} from "@checkstack/automation-common";
import type { AutomationTargetProvider, TargetReader } from "@checkstack/automation-backend-api";
import { resolveText } from "@checkstack/common";

/** The registry surface the resolver needs (a fake in tests). */
export interface TargetProviderLookup {
  getProvider(dimension: TargetDimension): AutomationTargetProvider | undefined;
}

/** What one part of a target contributed. */
export interface ResolvedTargetPart {
  dimension: TargetDimension;
  role: TargetDimensionRole;
  ids: string[];
  /** Systems selected (include / scope) or actually removed (exclude). */
  systemCount: number;
  unknownIds: string[];
  /** False when the part was skipped (unsupported or no provider). */
  applied: boolean;
}

export interface ResolvedTarget {
  /** Matching systems (readable ones only when a reader was given). */
  systemIds: string[];
  /** Matching systems the reader cannot read. Empty without a reader. */
  hiddenSystemIds: string[];
  /** Environment slices instance matching stays within. */
  environmentScope: { include?: string[]; exclude: string[] };
  parts: ResolvedTargetPart[];
  issues: TargetIssue[];
}

/** The built-in include dimensions that form a union (environments are a scope). */
const BUILTIN_UNION_DIMENSIONS: ReadonlyArray<TargetDimension> = [
  "systems",
  "groups",
  "teams",
];

/**
 * Include dimensions that form a union for one selection: the built-in union
 * dimensions plus every plugin-contributed dimension the selection lists.
 * Environments are a scope, never part of the union.
 */
function unionDimensionsOf(selection: TargetSelection | undefined): TargetDimension[] {
  const extra = selectionDimensions(selection).filter(
    (dimension) => !isBuiltinTargetDimension(dimension),
  );
  return [...BUILTIN_UNION_DIMENSIONS, ...extra];
}

const BUILTIN_DIMENSION_NOUN: Partial<
  Record<string, { one: string; many: string }>
> = {
  systems: { one: "system", many: "systems" },
  groups: { one: "group", many: "groups" },
  environments: { one: "environment", many: "environments" },
  teams: { one: "team", many: "teams" },
};

/**
 * The plural name of a dimension for messages: the built-in noun, else the
 * contributing provider's own label, else a neutral phrase. Never the raw
 * dimension id (a plugin-defined id needs its plugin-supplied name).
 */
export function dimensionNoun({
  dimension,
  providers,
}: {
  dimension: TargetDimension;
  providers: TargetProviderLookup;
}): { one: string; many: string } {
  const builtin = BUILTIN_DIMENSION_NOUN[dimension];
  if (builtin) return builtin;
  const provider = providers.getProvider(dimension);
  if (provider) {
    const label = resolveText(provider.label).toLowerCase();
    return { one: label, many: label };
  }
  return { one: "item of an unknown target type", many: "items of an unknown target type" };
}

/** The plural name of a dimension for messages (see `dimensionNoun`). */
export function dimensionName({
  dimension,
  providers,
}: {
  dimension: TargetDimension;
  providers: TargetProviderLookup;
}): string {
  return dimensionNoun({ dimension, providers }).many;
}

function idsOf(
  selection: TargetSelection | undefined,
  dimension: TargetDimension,
): string[] {
  return [...new Set(selectionIds({ selection, dimension }))];
}

/**
 * Why a dimension cannot be used, or undefined when it can. Checks the
 * outcome's declared dimensions first, then that a provider exists.
 */
export function dimensionProblem({
  dimension,
  allowedDimensions,
  providers,
  outcomeLabel,
}: {
  dimension: TargetDimension;
  allowedDimensions?: ReadonlyArray<TargetDimension>;
  providers: TargetProviderLookup;
  outcomeLabel?: string;
}): string | undefined {
  if (allowedDimensions && !allowedDimensions.includes(dimension)) {
    const subject = outcomeLabel ? `"${outcomeLabel}"` : "This outcome";
    const allowed = allowedDimensions
      .map((d) => dimensionName({ dimension: d, providers }))
      .join(", ");
    return `${subject} cannot be targeted by ${dimensionName({ dimension, providers })}. Use ${allowed} instead.`;
  }
  if (!providers.getProvider(dimension)) {
    return BUILTIN_DIMENSION_NOUN[dimension]
      ? `No plugin on this instance provides ${BUILTIN_DIMENSION_NOUN[dimension].many} as a target. Remove the ${BUILTIN_DIMENSION_NOUN[dimension].many} from the target.`
      : "The target uses a target type no installed plugin provides. Remove it from the target.";
  }
  return undefined;
}

export async function resolveTarget({
  target,
  providers,
  allowedDimensions,
  outcomeLabel,
  reader,
}: {
  target: Target;
  providers: TargetProviderLookup;
  /** The outcome's declared dimensions; absent = every dimension. */
  allowedDimensions?: ReadonlyArray<TargetDimension>;
  /** Outcome label for messages. */
  outcomeLabel?: string;
  /** Apply this principal's visibility to the matched systems. */
  reader?: TargetReader;
}): Promise<ResolvedTarget> {
  const issues: TargetIssue[] = [];
  const parts: ResolvedTargetPart[] = [];

  /** Resolve one part, recording issues; undefined when skipped. */
  const resolvePart = async ({
    selection,
    dimension,
    role,
    basePath,
  }: {
    selection: TargetSelection | undefined;
    dimension: TargetDimension;
    role: TargetDimensionRole;
    basePath: Array<string | number>;
  }): Promise<Set<string> | undefined> => {
    const ids = idsOf(selection, dimension);
    if (ids.length === 0) return undefined;
    const problem = dimensionProblem({
      dimension,
      allowedDimensions,
      providers,
      outcomeLabel,
    });
    const provider = providers.getProvider(dimension);
    if (problem || !provider) {
      issues.push({
        path: [...basePath, dimension],
        message: problem ?? `No provider for ${dimension}`,
      });
      parts.push({
        dimension,
        role,
        ids,
        systemCount: 0,
        unknownIds: [],
        applied: false,
      });
      return undefined;
    }
    const resolution = await provider.resolveSystems({ ids });
    const unknownIds = [...new Set(resolution.unknownIds)];
    const authored = selectionIds({ selection, dimension });
    for (const unknownId of unknownIds) {
      const index = authored.indexOf(unknownId);
      issues.push({
        path: [...basePath, dimension, ...(index === -1 ? [] : [index])],
        message: `Unknown ${dimensionNoun({ dimension, providers }).one} "${unknownId}". It may have been deleted; pick it again.`,
      });
    }
    const systems = new Set(resolution.systemIds);
    parts.push({
      dimension,
      role,
      ids,
      systemCount: systems.size,
      unknownIds,
      applied: true,
    });
    return systems;
  };

  // 1. Include union.
  let union: Set<string> | undefined;
  for (const dimension of unionDimensionsOf(target)) {
    const systems = await resolvePart({
      selection: target,
      dimension,
      role: "include",
      basePath: ["target"],
    });
    if (!systems) continue;
    union ??= new Set<string>();
    for (const id of systems) union.add(id);
  }

  // 2. Environments as a scope.
  const environmentIds = idsOf(target, "environments");
  const scope = await resolvePart({
    selection: target,
    dimension: "environments",
    role: "scope",
    basePath: ["target"],
  });

  let selected: Set<string>;
  if (union && scope) {
    selected = new Set([...union].filter((id) => scope.has(id)));
  } else if (union) {
    selected = union;
  } else if (scope) {
    selected = scope;
  } else {
    selected = new Set<string>();
  }

  // 3. Exclusions.
  for (const dimension of unionDimensionsOf(target.exclude)) {
    const excluded = await resolvePart({
      selection: target.exclude,
      dimension,
      role: "exclude",
      basePath: ["target", "exclude"],
    });
    if (!excluded) continue;
    let removed = 0;
    for (const id of excluded) {
      if (selected.delete(id)) removed++;
    }
    // An exclude part reports what it actually removed.
    const part = parts.at(-1);
    if (part) part.systemCount = removed;
  }

  const excludedEnvironmentIds = idsOf(target.exclude, "environments");
  if (excludedEnvironmentIds.length > 0) {
    const problem = dimensionProblem({
      dimension: "environments",
      allowedDimensions,
      providers,
      outcomeLabel,
    });
    if (problem) {
      issues.push({
        path: ["target", "exclude", "environments"],
        message: problem,
      });
    }
    parts.push({
      dimension: "environments",
      role: "exclude",
      ids: excludedEnvironmentIds,
      systemCount: 0,
      unknownIds: [],
      applied: !problem,
    });
  }

  const environmentScope: ResolvedTarget["environmentScope"] = {
    exclude: excludedEnvironmentIds,
  };
  if (scope) {
    environmentScope.include = environmentIds.filter(
      (id) => !excludedEnvironmentIds.includes(id),
    );
  }

  // 5. Visibility.
  const matched = [...selected];
  if (!reader) {
    return {
      systemIds: matched,
      hiddenSystemIds: [],
      environmentScope,
      parts,
      issues,
    };
  }
  const systemsProvider = providers.getProvider("systems");
  const readable = new Set(
    systemsProvider && matched.length > 0
      ? await systemsProvider.filterReadable({ ids: matched, reader })
      : [],
  );
  return {
    systemIds: matched.filter((id) => readable.has(id)),
    hiddenSystemIds: matched.filter((id) => !readable.has(id)),
    environmentScope,
    parts,
    issues,
  };
}

/**
 * Fast membership test for ONE system (the dispatch gate's hot path): uses
 * each provider's `containsSystem` instead of resolving the whole target.
 * Same semantics as {@link resolveTarget}; a part without a usable provider
 * contributes nothing, so a target with issues never matches by it. Does NOT
 * apply visibility; the caller filters by the run-as reader.
 */
export async function matchTargetMembership({
  target,
  providers,
  systemId,
  allowedDimensions,
}: {
  target: Target;
  providers: TargetProviderLookup;
  systemId: string;
  allowedDimensions?: ReadonlyArray<TargetDimension>;
}): Promise<{ matched: boolean; matchedBy: TargetDimension[] }> {
  const usable = (dimension: TargetDimension) =>
    allowedDimensions === undefined || allowedDimensions.includes(dimension)
      ? providers.getProvider(dimension)
      : undefined;
  const contains = async (
    selection: TargetSelection | undefined,
    dimension: TargetDimension,
  ): Promise<boolean | undefined> => {
    const ids = idsOf(selection, dimension);
    if (ids.length === 0) return undefined;
    const provider = usable(dimension);
    if (!provider) return false;
    return provider.containsSystem({ ids, systemId });
  };

  const matchedBy: TargetDimension[] = [];
  let hasUnion = false;
  for (const dimension of unionDimensionsOf(target)) {
    const result = await contains(target, dimension);
    if (result === undefined) continue;
    hasUnion = true;
    if (result) matchedBy.push(dimension);
  }
  const inScope = await contains(target, "environments");

  const included = hasUnion
    ? matchedBy.length > 0 && inScope !== false
    : inScope === true;
  if (inScope === true) matchedBy.push("environments");
  if (!included) return { matched: false, matchedBy: [] };

  for (const dimension of unionDimensionsOf(target.exclude)) {
    if (await contains(target.exclude, dimension)) {
      return { matched: false, matchedBy: [] };
    }
  }
  return { matched: true, matchedBy };
}

/**
 * One readable sentence for a resolved part, e.g.
 * "Include groups Payments, Checkout: 12 systems." Names come from the
 * provider's `describe` (only those the reader can see); unseen ids are
 * counted, never named.
 */
export function summarizeTargetPart({
  part,
  names,
  providers,
}: {
  part: ResolvedTargetPart;
  names: ReadonlyMap<string, string>;
  providers: TargetProviderLookup;
}): string {
  const noun = dimensionNoun({ dimension: part.dimension, providers });
  const named = part.ids.flatMap((id) => {
    const name = names.get(id);
    return name ? [name] : [];
  });
  const unnamed = part.ids.length - named.length;
  const list = [
    ...named,
    ...(unnamed > 0 ? [`${unnamed} other ${unnamed === 1 ? noun.one : noun.many}`] : []),
  ].join(", ");
  const label = part.ids.length === 1 ? noun.one : noun.many;
  if (!part.applied) {
    return `${capitalize(label)} ${list}: not applied (see issues).`;
  }
  const count = `${part.systemCount} ${part.systemCount === 1 ? "system" : "systems"}`;
  switch (part.role) {
    case "include": {
      return `Include ${label} ${list}: ${count}.`;
    }
    case "scope": {
      return `Limit to ${label} ${list}: ${count} linked.`;
    }
    case "exclude": {
      return part.dimension === "environments"
        ? `Exclude ${label} ${list}: those environment slices are skipped.`
        : `Exclude ${label} ${list}: ${count} removed.`;
    }
  }
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Names for ids, keyed by id. */
export function namesById(
  options: ReadonlyArray<TargetOption>,
): Map<string, string> {
  return new Map(options.map((option) => [option.id, option.name]));
}
