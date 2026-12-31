import {
  compareStatusWorstFirst,
  type StatusKind,
} from "@checkstack/common";
import { resolveSystemStatus } from "@checkstack/triage-common";
import type {
  CatalogHealthStatus,
  CatalogHealthStatuses,
  Group,
  System,
} from "@checkstack/catalog-common";

/** How the Systems page lists systems. */
export type SystemsView = "table" | "grouped";

/** URL params the Systems page owns (besides the shared filter facets). */
export const SYSTEMS_PARAM = {
  view: "view",
  preview: "preview",
  configure: "configure",
} as const;

/** Parse `?view=`; anything unknown is the default table. */
export function parseSystemsView(value: string | null): SystemsView {
  return value === "grouped" ? "grouped" : "table";
}

/**
 * The catalog's browse health vocabulary as a Porcelain status. A system
 * without a reported status (no health source, or no checks) is "no data",
 * never "up".
 */
export function catalogHealthToStatus(
  health: CatalogHealthStatus | undefined,
): StatusKind {
  switch (health) {
    case "healthy": {
      return "up";
    }
    case "degraded": {
      return "degraded";
    }
    case "unhealthy": {
      return "down";
    }
    default: {
      return "nodata";
    }
  }
}

/** One row of the Systems table. */
export interface SystemsTableRow {
  system: System;
  status: StatusKind;
  /** Names of the groups the system belongs to, in group order. */
  groupNames: string[];
  /** The groups the system belongs to, in group order (same order as `groupNames`). */
  groups: Array<{ id: string; name: string }>;
}

/**
 * Per-system issue verdicts from triage: the worst status of a system's
 * issues (`null` = only neutral issues, such as a minor incident). A system
 * absent from the map has no issue. `undefined` = triage did not answer.
 */
export type SystemVerdicts = ReadonlyMap<string, StatusKind | null>;

/**
 * Overlay the issue verdicts on the reported health so the health filter and
 * the group rollups agree with the status column: a system an open major
 * incident or a breaching SLO takes down is "unhealthy" even when every one
 * of its checks passes. Verdicts only ever make a status WORSE.
 */
export function overlayVerdicts({
  statuses,
  verdicts,
}: {
  statuses: CatalogHealthStatuses | null;
  verdicts: SystemVerdicts | undefined;
}): CatalogHealthStatuses | null {
  if (!verdicts) return statuses;
  const merged: CatalogHealthStatuses = { ...statuses };
  for (const [systemId, verdict] of verdicts) {
    if (verdict === "down") merged[systemId] = "unhealthy";
    else if (verdict === "degraded" && merged[systemId] !== "unhealthy") {
      merged[systemId] = "degraded";
    }
  }
  return merged;
}

/**
 * Table rows, worst status first (down, degraded, no data, ...), then by name.
 * Each status is the one status model (`resolveSystemStatus`): the worst of
 * the system's issue verdict and its measured health. `statuses` is undefined
 * while no health source reported and `verdicts` while triage did not answer.
 */
export function buildSystemsTableRows({
  systems,
  groups,
  statuses,
  verdicts,
}: {
  systems: readonly System[];
  groups: readonly Group[];
  statuses: CatalogHealthStatuses | undefined;
  verdicts?: SystemVerdicts | undefined;
}): SystemsTableRow[] {
  const groupsBySystem = new Map<string, Array<{ id: string; name: string }>>();
  const orderedGroups = groups.toSorted((a, b) => a.sortOrder - b.sortOrder);
  for (const group of orderedGroups) {
    for (const systemId of group.systemIds) {
      const memberOf = groupsBySystem.get(systemId) ?? [];
      memberOf.push({ id: group.id, name: group.name });
      groupsBySystem.set(systemId, memberOf);
    }
  }
  return systems
    .map(
      (system): SystemsTableRow => ({
        system,
        status: resolveSystemStatus({
          issueStatus: verdicts?.get(system.id) ?? null,
          healthStatus: catalogHealthToStatus(statuses?.[system.id]),
        }),
        groups: groupsBySystem.get(system.id) ?? [],
        groupNames: (groupsBySystem.get(system.id) ?? []).map((g) => g.name),
      }),
    )
    .toSorted(
      (a, b) =>
        compareStatusWorstFirst({ a: a.status, b: b.status }) ||
        a.system.name.localeCompare(b.system.name),
    );
}

/**
 * The systems of one group in the order of the table: worst first, then by
 * name. By name alone while no health source reported a status.
 */
export function sortSystemsWorstFirst({
  systems,
  statusBySystemId,
}: {
  systems: readonly System[];
  statusBySystemId: ReadonlyMap<string, StatusKind> | undefined;
}): System[] {
  const statusOf = (system: System): StatusKind => statusBySystemId?.get(system.id) ?? "nodata";
  return systems.toSorted(
    (a, b) =>
      compareStatusWorstFirst({ a: statusOf(a), b: statusOf(b) }) || a.name.localeCompare(b.name),
  );
}

/**
 * The one resolved status of every system (issue verdict combined with check
 * health), keyed by system id, for surfaces that render per-row state badges
 * without building table rows (the Configure list).
 */
export function resolveSystemStatuses({
  systems,
  statuses,
  verdicts,
}: {
  systems: readonly System[];
  statuses: CatalogHealthStatuses | undefined;
  verdicts?: SystemVerdicts | undefined;
}): ReadonlyMap<string, StatusKind> {
  return new Map(
    systems.map((system) => [
      system.id,
      resolveSystemStatus({
        issueStatus: verdicts?.get(system.id) ?? null,
        healthStatus: catalogHealthToStatus(statuses?.[system.id]),
      }),
    ]),
  );
}

/** Group chips a row shows before the rest moves behind "+N more". */
const GROUP_CHIPS = 3;

/**
 * The groups a row shows as chips and how many it folds away. One group more
 * than the limit is shown too: "+1 more" would take the same room. PURE.
 */
export function splitGroupChips<T extends { name: string }>({
  groups,
}: {
  groups: readonly T[];
}): { shown: T[]; moreCount: number } {
  const sorted = groups.toSorted((a, b) => a.name.localeCompare(b.name));
  if (sorted.length <= GROUP_CHIPS + 1) return { shown: sorted, moreCount: 0 };
  return {
    shown: sorted.slice(0, GROUP_CHIPS),
    moreCount: sorted.length - GROUP_CHIPS,
  };
}
