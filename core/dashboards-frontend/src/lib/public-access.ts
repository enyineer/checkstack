import type { Panel } from "@checkstack/dashboards-common";

/**
 * The distinct data source ids a dashboard's panels query, in first-use order.
 * Hidden queries are included on purpose: they are one toggle away from
 * running, and the warning should not appear and disappear with it.
 */
export function panelDataSourceIds({
  panels,
}: {
  panels: readonly Pick<Panel, "queries">[];
}): string[] {
  const ids = new Set<string>();
  for (const panel of panels) {
    for (const query of panel.queries ?? []) ids.add(query.dataSourceId);
  }
  return [...ids];
}
