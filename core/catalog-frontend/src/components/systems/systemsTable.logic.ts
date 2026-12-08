import {
  compareStatusWorstFirst,
  type StatusKind,
} from "@checkstack/common";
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
}

/**
 * Table rows, worst status first (down, degraded, no data, ...), then by name.
 * `statuses` is undefined while no health source reported: every row is then
 * "no data" and the order is by name.
 */
export function buildSystemsTableRows({
  systems,
  groups,
  statuses,
}: {
  systems: readonly System[];
  groups: readonly Group[];
  statuses: CatalogHealthStatuses | undefined;
}): SystemsTableRow[] {
  const groupsBySystem = new Map<string, string[]>();
  const orderedGroups = groups.toSorted((a, b) => a.sortOrder - b.sortOrder);
  for (const group of orderedGroups) {
    for (const systemId of group.systemIds) {
      const names = groupsBySystem.get(systemId) ?? [];
      names.push(group.name);
      groupsBySystem.set(systemId, names);
    }
  }
  return systems
    .map(
      (system): SystemsTableRow => ({
        system,
        status: catalogHealthToStatus(statuses?.[system.id]),
        groupNames: groupsBySystem.get(system.id) ?? [],
      }),
    )
    .toSorted(
      (a, b) =>
        compareStatusWorstFirst({ a: a.status, b: b.status }) ||
        a.system.name.localeCompare(b.system.name),
    );
}
