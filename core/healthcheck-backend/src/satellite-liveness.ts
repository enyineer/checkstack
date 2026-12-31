import type { Environment } from "@checkstack/catalog-common";
import {
  resolveRunSlices,
  resolveSatelliteRunSlices,
  selectionAllowsSlice,
} from "./effective-environments";

/**
 * What a satellite-only check should do when the core reaches its tick.
 *
 * ## The bug this exists to close
 *
 * A check with `includeLocal: false` and assigned satellites is executed BY
 * those satellites; the core's own tick has nothing to run and returned
 * immediately. If every assigned satellite is offline, nobody executes it - and
 * because the core recorded nothing at all, the check kept displaying whatever
 * status it last had, indefinitely. A dead probe was indistinguishable from a
 * passing one, which is the single worst failure mode a monitoring tool can
 * have.
 *
 * So the core now records a `degraded` run instead of staying silent.
 * `degraded` rather than `unhealthy` because the target may be perfectly
 * healthy - what failed is our ability to observe it. Marking it unhealthy
 * would raise incident-grade alarms about services that are fine, every time a
 * satellite host reboots.
 */
export type SatelliteOnlyOutcome =
  /** Satellites are executing this check; the core has nothing to do. */
  | "satellites-executing"
  /** No assigned satellite is online - record a stale run so the gap is visible. */
  | "record-unobservable";

export function resolveSatelliteOnlyOutcome({
  satelliteIds,
  onlineSatelliteIds,
}: {
  /** Satellites assigned to this check. */
  satelliteIds: readonly string[];
  /**
   * Currently-online satellite ids. `undefined` when liveness could not be
   * determined at all (no resolver wired, or the lookup failed).
   */
  onlineSatelliteIds?: readonly string[];
}): SatelliteOnlyOutcome {
  // Unknown liveness must NEVER manufacture a degraded run: a transient failure
  // to reach the satellite service would otherwise mark every satellite-only
  // check degraded across the fleet at once. Staying silent is the pre-existing
  // behavior and the safe direction for an unknown.
  if (onlineSatelliteIds === undefined) return "satellites-executing";

  // An empty assignment set has nothing to be offline. `[].some()` is false, so
  // without this guard a check with no satellites would be reported as
  // unobservable - a degraded run for a configuration that cannot produce one.
  if (satelliteIds.length === 0) return "satellites-executing";

  const online = new Set(onlineSatelliteIds);
  const anyOnline = satelliteIds.some((id) => online.has(id));

  return anyOnline ? "satellites-executing" : "record-unobservable";
}

/** The result payload recorded for an unobservable run. */
export function buildUnobservableResult({
  satelliteIds,
}: {
  satelliteIds: readonly string[];
}): Record<string, unknown> {
  const count = satelliteIds.length;
  return {
    error:
      `No assigned satellite is online (${count} assigned), so this check could not be executed. ` +
      "The target's actual health is unknown - this is a monitoring gap, not a confirmed outage.",
    satelliteOffline: true,
    assignedSatelliteCount: count,
  };
}

/**
 * The slices an unobservable check leaves without a result: one per assigned
 * satellite, for the environment this job owns.
 *
 * A satellite-only check is judged by its satellites' runs alone, so the gap
 * has to be recorded where the missing runs would have been. A run without a
 * satellite would be stored and never counted, and the check would keep the
 * last result of a satellite that is gone.
 */
export function unobservableSlices({
  satelliteIds,
  satelliteEnvironmentIds,
  environmentId,
  environmentIds,
  membership,
}: {
  satelliteIds: readonly string[];
  satelliteEnvironmentIds: Record<string, string[] | null> | null | undefined;
  /** The environment this job owns. */
  environmentId: string | null;
  /** The assignment's own environment selection. */
  environmentIds: string[] | null | undefined;
  /** The system's environments now; `undefined` when the catalog did not answer. */
  membership: Environment[] | undefined;
}): Array<{ satelliteId: string; environmentId: string | null }> {
  if (!membership && !selectionAllowsSlice({ environmentIds, environmentId })) return [];
  return satelliteIds.flatMap((satelliteId) => {
    const selector = satelliteEnvironmentIds?.[satelliteId];
    if (!membership) {
      const covered =
        environmentId === null || !selector || selector.includes(environmentId);
      return covered ? [{ satelliteId, environmentId }] : [];
    }
    const slices = resolveSatelliteRunSlices({
      environmentIds,
      membership,
      satelliteEnvironmentIds: selector,
    });
    if (slices.some((slice) => (slice?.id ?? null) === environmentId)) {
      return [{ satelliteId, environmentId }];
    }
    // This satellite runs the check once, without an environment. The check
    // still has one job per environment: only the first of them records it.
    const [first] = resolveRunSlices({ environmentIds, membership });
    const ownsSingleRun = first !== undefined && environmentId === (first?.id ?? null);
    return slices.includes(null) && ownsSingleRun
      ? [{ satelliteId, environmentId: null }]
      : [];
  });
}

/**
 * The `persistRunAndReact` arguments for an unobservable run.
 *
 * Extracted so the RECORDED VALUES - degraded, the slice of the silent
 * satellite - are pinned by a test.
 */
export function buildUnobservableRun({
  satelliteId,
  satelliteLabel,
  environmentId,
  satelliteIds,
}: {
  satelliteId: string;
  /** The label of the satellite's own runs; unknown when it never reported. */
  satelliteLabel: string | undefined;
  environmentId: string | null;
  satelliteIds: readonly string[];
}): {
  status: "degraded";
  environmentId: string | null;
  sourceId: string;
  sourceLabel: string;
  result: Record<string, unknown>;
} {
  return {
    // Degraded, NOT unhealthy: the target may be perfectly healthy and what
    // failed is our ability to observe it. Unhealthy would raise
    // incident-grade alarms about healthy services on every satellite reboot.
    status: "degraded",
    environmentId,
    sourceId: satelliteId,
    sourceLabel: satelliteLabel ?? "Satellite",
    result: buildUnobservableResult({ satelliteIds }),
  };
}
