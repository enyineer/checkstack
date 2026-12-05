import type { DashboardSummary } from "@checkstack/dashboards-common";

/** Group label of dashboards that belong to no system. */
export const GLOBAL_GROUP_NAME = "Global dashboards";

export interface DashboardGroup {
  /** The system id, or null for the global (system-less) group. */
  systemId: string | null;
  systemName: string;
  dashboards: DashboardSummary[];
}

/**
 * Group dashboards by system name, filtered by a search term. Global
 * dashboards form their own group, listed first.
 */
export function groupDashboards({
  dashboards,
  systemNames,
  search,
}: {
  dashboards: DashboardSummary[];
  systemNames: ReadonlyMap<string, string>;
  search: string;
}): DashboardGroup[] {
  const term = search.trim().toLowerCase();
  const nameOf = (systemId: string | null) =>
    systemId === null ? GLOBAL_GROUP_NAME : (systemNames.get(systemId) ?? "Unknown system");
  const groups = new Map<string | null, DashboardSummary[]>();
  for (const d of dashboards) {
    const haystack = [d.title, d.description ?? "", nameOf(d.systemId), ...d.tags]
      .join(" ")
      .toLowerCase();
    if (term && !haystack.includes(term)) continue;
    const list = groups.get(d.systemId) ?? [];
    list.push(d);
    groups.set(d.systemId, list);
  }
  return [...groups.entries()]
    .map(([systemId, list]) => ({
      systemId,
      systemName: nameOf(systemId),
      dashboards: list.toSorted((a, b) => a.title.localeCompare(b.title)),
    }))
    .toSorted(
      (a, b) =>
        Number(b.systemId === null) - Number(a.systemId === null) ||
        a.systemName.localeCompare(b.systemName),
    );
}
