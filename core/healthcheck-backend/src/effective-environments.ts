import type { Environment } from "@checkstack/catalog-common";
import {
  runsLocally,
  selectorIncludesEnvironment,
  sourceCoversEnvironment,
  type SourceSelector,
} from "@checkstack/healthcheck-common";

/**
 * The resolved environment a single fanned-out run executes for. A subset of
 * the catalog `Environment` carrying only the run-relevant fields. `fields`
 * is the environment's free-form custom metadata (verbatim values) - it is
 * surfaced to collectors via `CollectorRunContext.environment.fields`
 * (metadata only, never secrets).
 */
export interface EffectiveEnvironment {
  id: string;
  name: string;
  fields: Record<string, unknown>;
}

/**
 * Resolve the effective set of environments a (config, system) assignment
 * fans out into for one tick.
 *
 * Semantics (locked, §2/§7.1 of the environments plan):
 * - `environmentIds === null` => ALL environments the system currently
 *   belongs to (the `membership` set).
 * - `environmentIds === []`   => OPT OUT: an empty result, meaning the check
 *   runs exactly ONCE with no environment in context (env-less run).
 * - non-empty `environmentIds` => exactly those ids, INTERSECTED with the
 *   current membership. An explicit id no longer in membership silently
 *   drops (consistent with stale-ref pruning in the GitOps groups reconcile).
 *
 * An empty result does not say why it is empty; {@link resolveRunSlices} turns
 * it into the runs to do.
 *
 * Membership order is preserved so fan-out order is deterministic.
 */
export function resolveEffectiveEnvironments({
  environmentIds,
  membership,
}: {
  environmentIds: string[] | null | undefined;
  membership: Environment[];
}): EffectiveEnvironment[] {
  const toEffective = (env: Environment): EffectiveEnvironment => ({
    id: env.id,
    name: env.name,
    fields: env.metadata ?? {},
  });

  // null / undefined => all current environments.
  if (environmentIds === null || environmentIds === undefined) {
    return membership.map((env) => toEffective(env));
  }

  // [] => opt out (env-less single run).
  if (environmentIds.length === 0) {
    return [];
  }

  // Non-empty => explicit subset intersected with current membership,
  // preserving membership order; stale ids silently drop.
  const wanted = new Set(environmentIds);
  return membership
    .filter((env) => wanted.has(env.id))
    .map((env) => toEffective(env));
}

/** One run of a check on a system: its environment, or `null` for none. */
export type RunSlice = EffectiveEnvironment | null;

/**
 * The runs an assignment fans out into for one tick.
 *
 * - one per effective environment, or
 * - `[null]`, one run without an environment: the assignment opted out (`[]`),
 *   or takes all environments (`null`) and the system has none, or
 * - `[]`, no run at all: the assignment names environments and the system is in
 *   none of them (they were deleted, or it left them). A run without an
 *   environment would probe a target nobody chose and report a false outage.
 *
 * `membership` must be a successful read: a failed one is not "no environments".
 */
export function resolveRunSlices({
  environmentIds,
  membership,
}: {
  environmentIds: string[] | null | undefined;
  membership: Environment[];
}): RunSlice[] {
  const effective = resolveEffectiveEnvironments({ environmentIds, membership });
  if (effective.length > 0) return effective;
  return namesEnvironments(environmentIds) ? [] : [null];
}

function namesEnvironments(environmentIds: string[] | null | undefined): boolean {
  return (environmentIds ?? []).length > 0;
}

/**
 * Whether an assignment may run for `environmentId` going by its selection
 * alone. For when the system's environments could not be read: the slice was
 * valid when it was scheduled, and only the selection can rule it out.
 */
export function selectionAllowsSlice({
  environmentIds,
  environmentId,
}: {
  environmentIds: string[] | null | undefined;
  environmentId: string | null;
}): boolean {
  return environmentId === null
    ? !namesEnvironments(environmentIds)
    : selectorIncludesEnvironment({ environmentIds, environmentId });
}

/**
 * Narrow an assignment's runs to those a SPECIFIC satellite should do.
 *
 * A satellite's selector can only ever narrow, never widen: the assignment
 * decides which environments exist for this check, and the satellite decides
 * which of those it is responsible for. That ordering is what lets a prod
 * satellite run only prod without being able to reach environments the
 * assignment itself excluded.
 *
 * - `undefined` / `null` => every run of the assignment.
 * - `[]`                 => opt out: one env-less run on this satellite.
 * - non-empty            => exactly those environments of the assignment; when
 *   none is left, no run (see {@link resolveRunSlices}).
 *
 * An assignment that opted out of environments, or runs nowhere, does so on
 * every satellite. Order follows the assignment.
 */
export function resolveSatelliteRunSlices({
  environmentIds,
  membership,
  satelliteEnvironmentIds,
}: {
  environmentIds: string[] | null | undefined;
  membership: Environment[];
  satelliteEnvironmentIds: string[] | null | undefined;
}): RunSlice[] {
  const slices = resolveRunSlices({ environmentIds, membership });
  const optedOut = environmentIds?.length === 0;
  if (optedOut || slices.length === 0) return slices;
  if (satelliteEnvironmentIds === null || satelliteEnvironmentIds === undefined) {
    return slices;
  }
  if (satelliteEnvironmentIds.length === 0) return [null];
  const wanted = new Set(satelliteEnvironmentIds);
  return slices.filter((slice) => slice !== null && wanted.has(slice.id));
}

/** Where an assignment runs: its environments and its locations. */
export type AssignmentSelection = SourceSelector & {
  environmentIds: string[] | null | undefined;
};

/** The satellites that run it now, and `null` for the core when it does. */
function sourcesOf({
  includeLocal,
  satelliteIds,
}: Pick<AssignmentSelection, "includeLocal" | "satelliteIds">): (string | null)[] {
  return [...(runsLocally({ includeLocal, satelliteIds }) ? [null] : []), ...(satelliteIds ?? [])];
}

/**
 * The environment ids (`null`: without one) that at least one location of the
 * assignment runs now. Narrower than {@link resolveRunSlices} when only
 * satellites run the check and each covers some of the environments. An entry
 * in `satelliteEnvironmentIds` of a satellite that is not assigned counts for
 * nothing.
 */
export function resolveWatchedEnvironmentIds({
  membership,
  ...selection
}: AssignmentSelection & { membership: Environment[] }): Set<string | null> {
  return new Set(
    sourcesOf(selection)
      .flatMap((sourceId) =>
        resolveSatelliteRunSlices({
          environmentIds: selection.environmentIds,
          membership,
          satelliteEnvironmentIds:
            sourceId === null ? null : selection.satelliteEnvironmentIds?.[sourceId],
        }),
      )
      .map((slice) => slice?.id ?? null),
  );
}

/**
 * The same question for one slice going by the settings alone, for a caller
 * that does not know the system's environments.
 */
export function anySourceMayRunSlice({
  environmentId,
  ...selection
}: AssignmentSelection & { environmentId: string | null }): boolean {
  const { environmentIds, satelliteEnvironmentIds } = selection;
  return sourcesOf(selection).some((sourceId) => {
    if (!sourceCoversEnvironment({ sourceId, environmentId, environmentIds, satelliteEnvironmentIds }))
      return false;
    const optedOutAlone =
      environmentId === null &&
      sourceId !== null &&
      satelliteEnvironmentIds?.[sourceId]?.length === 0;
    return optedOutAlone || selectionAllowsSlice({ environmentIds, environmentId });
  });
}
