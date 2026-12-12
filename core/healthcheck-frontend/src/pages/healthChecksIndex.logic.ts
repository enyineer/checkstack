import type { SystemHealthStatus } from "@checkstack/healthcheck-common";
import { healthStatusToKind } from "@checkstack/healthcheck-common";
import { STATUS_RANK, type StatusKind } from "@checkstack/common";

/**
 * Pure helpers for the Health checks index (Monitors > Health checks): the
 * Checks / Runs tabs and the per-check status rollup the Checks
 * table and the Monitors landing count read.
 */

/**
 * The index tabs. The former `configure` tab (platform notification defaults)
 * moved to Settings > Platform > Health checks; the page redirects
 * `?tab=configure` there (`healthChecksIndexLegacyTarget`).
 */
export const HEALTH_CHECK_TABS = ["checks", "runs"] as const;
export type HealthCheckTab = (typeof HEALTH_CHECK_TABS)[number];

/**
 * The tab from `?tab=`, falling back to `fallback` (the Runs route opens on
 * Runs). A tab the caller may not see falls back to Checks.
 */
export function healthCheckTabFromSearch({
  searchParams,
  fallback,
  visible,
}: {
  searchParams: URLSearchParams;
  fallback: HealthCheckTab;
  visible: ReadonlySet<HealthCheckTab>;
}): HealthCheckTab {
  const raw = searchParams.get("tab");
  const tab = HEALTH_CHECK_TABS.find((candidate) => candidate === raw) ?? fallback;
  return visible.has(tab) ? tab : "checks";
}

/** One check's slice of the bulk matrix (the fields this page reads). */
interface CheckStatusEntry {
  configurationId: string;
  status: SystemHealthStatus;
  lastRunAt?: Date;
}

/** The bulk matrix shape (`getBulkSystemHealthMatrix.statuses`). */
export type HealthMatrix = Record<
  string,
  {
    checkStatuses: CheckStatusEntry[];
    environments: Record<string, { checkStatuses: CheckStatusEntry[] }>;
  }
>;

/** A check's rollup across the systems it runs on. */
export interface CheckRollup {
  /** Worst status over every system the check runs on. */
  kind: StatusKind;
  /** How many systems report this check. */
  systemCount: number;
  /** Most recent run across those systems. */
  lastRunAt?: Date;
}

/**
 * Roll the per-system matrix up per check: the worst status across every
 * system it runs on, in the selected environment when one is chosen
 * (otherwise the cross-environment rollup).
 */
export function rollupByCheck({
  matrix,
  environmentId,
}: {
  matrix: HealthMatrix;
  environmentId: string | undefined;
}): Map<string, CheckRollup> {
  const byCheck = new Map<string, CheckRollup>();
  for (const system of Object.values(matrix)) {
    const entries = environmentId
      ? (system.environments[environmentId]?.checkStatuses ?? [])
      : system.checkStatuses;
    for (const entry of entries) {
      const kind = healthStatusToKind({ status: entry.status });
      const previous = byCheck.get(entry.configurationId);
      if (!previous) {
        byCheck.set(entry.configurationId, {
          kind,
          systemCount: 1,
          lastRunAt: entry.lastRunAt,
        });
        continue;
      }
      byCheck.set(entry.configurationId, {
        kind: STATUS_RANK[kind] > STATUS_RANK[previous.kind] ? kind : previous.kind,
        systemCount: previous.systemCount + 1,
        lastRunAt: latest({ a: previous.lastRunAt, b: entry.lastRunAt }),
      });
    }
  }
  return byCheck;
}

function latest({ a, b }: { a?: Date; b?: Date }): Date | undefined {
  if (!a) return b;
  if (!b) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

/**
 * A row's displayed status: a paused check shows Paused whatever its last
 * runs said; a check with no runs anywhere shows No data.
 */
export function checkRowKind({
  paused,
  rollup,
}: {
  paused: boolean;
  rollup: CheckRollup | undefined;
}): StatusKind {
  if (paused) return "paused";
  return rollup?.kind ?? "nodata";
}

/**
 * How many checks are failing (Down on at least one system) - the Monitors
 * landing count. Paused checks are left out.
 */
export function countFailingChecks({
  rollups,
  pausedIds,
}: {
  rollups: ReadonlyMap<string, CheckRollup>;
  pausedIds?: ReadonlySet<string>;
}): number {
  let failing = 0;
  for (const [configurationId, rollup] of rollups) {
    if (pausedIds?.has(configurationId)) continue;
    if (rollup.kind === "down") failing += 1;
  }
  return failing;
}
