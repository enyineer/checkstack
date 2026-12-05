import type { Panel } from "@checkstack/dashboards-common";

/**
 * Starter layouts offered when creating a dashboard. A template only names
 * data source ids; panels whose data source is not installed are dropped, so
 * a template degrades gracefully when a plugin is missing.
 */
export interface DashboardTemplate {
  id: string;
  label: string;
  description: string;
  panels: Panel[];
}

const HEALTH_METRICS = "healthcheck.metrics";
const HEALTH_STATUS = "healthcheck.status";
const SLO = "slo.objectives";

const overviewPanels: Panel[] = [
  {
    id: "p-status",
    type: "dashboards.status",
    title: "Health checks",
    gridPos: { x: 0, y: 0, w: 8, h: 8 },
    queries: [
      { refId: "A", dataSourceId: HEALTH_STATUS, query: { includeSystemRow: true }, hidden: false },
    ],
    options: { layout: "list" },
  },
  {
    id: "p-success",
    type: "dashboards.stat",
    title: "Success rate",
    gridPos: { x: 8, y: 0, w: 4, h: 4 },
    queries: [
      { refId: "A", dataSourceId: HEALTH_METRICS, query: { metric: "successRate" }, hidden: false },
    ],
    options: {
      unit: "percent",
      decimals: 2,
      reducer: "mean",
      graphMode: "area",
      thresholds: {
        mode: "absolute",
        base: "down",
        steps: [
          { value: 95, color: "warn" },
          { value: 99, color: "ok" },
        ],
      },
    },
  },
  {
    id: "p-failures",
    type: "dashboards.stat",
    title: "Failed runs",
    gridPos: { x: 8, y: 4, w: 4, h: 4 },
    queries: [
      { refId: "A", dataSourceId: HEALTH_METRICS, query: { metric: "failures" }, hidden: false },
    ],
    options: {
      unit: "short",
      reducer: "sum",
      graphMode: "area",
      thresholds: {
        mode: "absolute",
        base: "ok",
        steps: [{ value: 1, color: "down" }],
      },
    },
  },
  {
    id: "p-slo",
    type: "dashboards.bargauge",
    title: "SLO availability",
    gridPos: { x: 12, y: 0, w: 12, h: 8 },
    queries: [
      { refId: "A", dataSourceId: SLO, query: { mode: "availability" }, hidden: false },
    ],
    options: { unit: "percent", decimals: 3, reducer: "last", min: 90, max: 100 },
  },
  {
    id: "p-latency",
    type: "dashboards.timeseries",
    title: "Latency",
    gridPos: { x: 0, y: 8, w: 24, h: 9 },
    queries: [
      { refId: "A", dataSourceId: HEALTH_METRICS, query: { metric: "latencyAvg" }, legend: "avg {{name}}", hidden: false },
      { refId: "B", dataSourceId: HEALTH_METRICS, query: { metric: "latencyP95" }, legend: "p95 {{name}}", hidden: false },
    ],
    options: { unit: "ms", style: "line", legend: "bottom" },
  },
];

export const DASHBOARD_TEMPLATES: readonly DashboardTemplate[] = [
  {
    id: "blank",
    label: "Blank",
    description: "Start with an empty canvas and add panels yourself.",
    panels: [],
  },
  {
    id: "overview",
    label: "Service overview",
    description: "Health check status, success rate, failures, SLOs and latency.",
    panels: overviewPanels,
  },
];

/**
 * Panels of `template` whose queries all use installed data sources. Static
 * panels (no queries) are always kept; the layout compacts on first render.
 */
export function instantiateTemplate({
  template,
  installedDataSourceIds,
}: {
  template: DashboardTemplate;
  installedDataSourceIds: ReadonlySet<string>;
}): Panel[] {
  return template.panels
    .filter((panel) => panel.queries.every((q) => installedDataSourceIds.has(q.dataSourceId)))
    .map((panel) => structuredClone(panel));
}
