/**
 * Pure helpers for deciding which run slices currently CONTRIBUTE to a
 * (system, config) assignment's aggregate/rollup.
 *
 * A "slice" is one independently-evaluated stream of runs. It is keyed by BOTH
 * dimensions a check can fan out over:
 *
 * - the ENVIRONMENT it probed (`environmentId`, `null` = env-less), and
 * - the SOURCE that probed it (`sourceId`, `null` = the local core, a uuid = a
 *   satellite).
 *
 * Both dimensions must key the slice, because both interleave in the runs
 * table. Slicing by environment alone was a real reported bug: a system with a
 * healthy local check and a permanently-failing satellite check read HEALTHY,
 * because both sources' runs landed in one environment slice, the consecutive
 * evaluator's streak broke on every alternation, no threshold was ever reached,
 * and evaluation fell through to its healthy default. The same masking argument
 * the backend already documents for environments applies verbatim to sources -
 * sources were simply never considered.
 *
 * This lives in `*-common` (next to {@link ./environment-slices.ts}) because the
 * backend rollup and the frontend overview must agree, byte-for-byte, on when a
 * slice is "effective" vs orphaned. Everything here is derived from durable
 * Postgres state (the assignment's selectors plus which keys actually have
 * runs), so it returns the SAME answer on every pod without a catalog read.
 */

import {
  selectEffectiveEnvKeys,
  type EnvironmentSelector,
} from "./environment-slices";

/**
 * One independently-evaluated run stream: an (environment, source) pair.
 * `environmentId: null` is the env-less slice; `sourceId: null` is the local
 * core.
 */
export interface RunSliceKey {
  environmentId: string | null;
  sourceId: string | null;
}

/**
 * The source half of an assignment's fan-out, as stored on the assignment row.
 *
 * `satelliteEnvironmentIds` narrows an individual satellite's environments (a
 * prod satellite probing only prod); an absent/`null` entry means that
 * satellite runs everything the assignment resolves to.
 */
export interface SourceSelector {
  includeLocal: boolean;
  satelliteIds: string[] | null | undefined;
  satelliteEnvironmentIds: Record<string, string[] | null> | null | undefined;
}

/** Stable string key for a slice, for use in Sets/Maps. */
export function runSliceKeyOf({ environmentId, sourceId }: RunSliceKey): string {
  return `${environmentId ?? ""}\u0000${sourceId ?? ""}`;
}

/**
 * Does this assignment currently execute locally?
 *
 * `includeLocal` is only meaningful once satellites are assigned - an
 * assignment with no satellites runs on the core no matter what the flag says
 * (the column defaults to `true`, but a row that had its satellites removed can
 * be left with `includeLocal: false` and would otherwise have NO effective
 * source at all, silently dropping every run it produces).
 */
export function runsLocally({
  includeLocal,
  satelliteIds,
}: Pick<SourceSelector, "includeLocal" | "satelliteIds">): boolean {
  if (!satelliteIds || satelliteIds.length === 0) return true;
  return includeLocal;
}

/**
 * Whether a source slice currently CONTRIBUTES: the local slice when the
 * assignment still runs locally, a satellite slice while that satellite is
 * still assigned.
 *
 * Excluding de-assigned sources matters for the same reason as disabled
 * environments: no health-change event fires for a slice that stopped producing
 * runs, so an unassigned satellite's last failing runs would drag the rollup via
 * worst-wins until they aged out of the bounded window.
 */
export function isSourceSliceEffective({
  sourceId,
  includeLocal,
  satelliteIds,
}: { sourceId: string | null } & Pick<
  SourceSelector,
  "includeLocal" | "satelliteIds"
>): boolean {
  if (sourceId === null) return runsLocally({ includeLocal, satelliteIds });
  return (satelliteIds ?? []).includes(sourceId);
}

/**
 * The environment selector in force for ONE source: the assignment's own
 * selector, narrowed (never widened) by that satellite's per-satellite scope.
 *
 * Mirrors the backend's `resolveSatelliteRunSlices`, but at the SELECTOR
 * level so it stays catalog-free.
 */
export function selectorForSource({
  sourceId,
  environmentIds,
  satelliteEnvironmentIds,
}: {
  sourceId: string | null;
} & Pick<SourceSelector, "satelliteEnvironmentIds"> & {
    environmentIds: EnvironmentSelector;
  }): EnvironmentSelector {
  if (sourceId === null) return environmentIds;
  const narrow = satelliteEnvironmentIds?.[sourceId];
  // Absent or explicitly null: this satellite runs the assignment's full set.
  if (narrow === undefined || narrow === null) return environmentIds;
  // Opt out: this satellite runs once, with no environment in context.
  if (narrow.length === 0) return [];
  // A satellite can only NARROW. With no assignment-level restriction
  // (`null`/`undefined` = all envs) the satellite's own list is the result.
  if (environmentIds === null || environmentIds === undefined) return narrow;
  if (environmentIds.length === 0) return [];
  return narrow.filter((id) => environmentIds.includes(id));
}

/**
 * Whether a source's OWN narrowing leaves it this environment. The core has
 * none, so it always does. Says nothing about the assignment's selection or
 * whether the source is still assigned.
 */
export function sourceCoversEnvironment({
  sourceId,
  environmentId,
  environmentIds,
  satelliteEnvironmentIds,
}: RunSliceKey &
  Pick<SourceSelector, "satelliteEnvironmentIds"> & {
    environmentIds: EnvironmentSelector;
  }): boolean {
  if (sourceId === null) return true;
  const narrow = satelliteEnvironmentIds?.[sourceId];
  if (narrow === undefined || narrow === null) return true;
  // Without an environment: the satellite or the whole assignment opted out.
  if (environmentId === null) return narrow.length === 0 || environmentIds?.length === 0;
  return narrow.includes(environmentId);
}

/**
 * Given an assignment's selectors and the DISTINCT (environment, source) keys
 * that actually have runs, return the subset of slices that are currently
 * EFFECTIVE (contribute to the rollup).
 *
 * Sources are filtered first, then each surviving source's environments are
 * filtered INDEPENDENTLY via {@link selectEffectiveEnvKeys}. Per-source env
 * resolution is what makes a mixed fan-out come out right: a satellite narrowed
 * to `[]` runs env-less, so ITS env-less slice is live even while the local
 * source fans out to concrete environments - a single global
 * `hasLiveSelectedEnvSlice` would wrongly orphan it.
 *
 * When `environmentScope` is provided the caller has already pinned one
 * environment (the per-environment view); only the source dimension is filtered,
 * because the pinned environment is the user's explicit choice rather than
 * something to re-derive. A satellite narrowed away from that environment is
 * dropped with it: its last runs there would fail the check forever. So is
 * everything of an environment the system has left (`systemEnvironmentIds`),
 * also when it is asked for by name.
 */
export function selectEffectiveRunSlices({
  environmentIds,
  includeLocal,
  satelliteIds,
  satelliteEnvironmentIds,
  presentSlices,
  environmentScope,
  systemEnvironmentIds,
}: SourceSelector & {
  environmentIds: EnvironmentSelector;
  presentSlices: Iterable<RunSliceKey>;
  /**
   * The environments the system belongs to now. A slice of any other
   * environment is dropped: nothing checks it any more, so its last result
   * must not speak for the system nor for that environment. `undefined` when they are not known, which
   * drops nothing.
   */
  systemEnvironmentIds?: readonly string[] | undefined;
  environmentScope?: string | null;
}): RunSliceKey[] {
  const bySource = new Map<string | null, (string | null)[]>();
  for (const slice of presentSlices) {
    if (!isSourceSliceEffective({ sourceId: slice.sourceId, includeLocal, satelliteIds }))
      continue;
    if (environmentScope !== undefined && slice.environmentId !== environmentScope)
      continue;
    if (
      systemEnvironmentIds &&
      slice.environmentId !== null &&
      !systemEnvironmentIds.includes(slice.environmentId)
    )
      continue;
    const envs = bySource.get(slice.sourceId);
    if (envs) envs.push(slice.environmentId);
    else bySource.set(slice.sourceId, [slice.environmentId]);
  }

  const out: RunSliceKey[] = [];
  for (const [sourceId, presentEnvKeys] of bySource) {
    if (environmentScope !== undefined) {
      if (
        !sourceCoversEnvironment({
          sourceId,
          environmentId: environmentScope,
          environmentIds,
          satelliteEnvironmentIds,
        })
      )
        continue;
      out.push({ environmentId: environmentScope, sourceId });
      continue;
    }
    const effective = selectEffectiveEnvKeys({
      environmentIds: selectorForSource({
        sourceId,
        environmentIds,
        satelliteEnvironmentIds,
      }),
      presentEnvKeys,
    });
    for (const environmentId of effective) out.push({ environmentId, sourceId });
  }
  return out;
}
