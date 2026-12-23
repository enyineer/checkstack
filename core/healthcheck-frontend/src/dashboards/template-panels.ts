import { DashboardTemplatePanelsSlot } from "@checkstack/dashboards-common";
import { extensionScope } from "@checkstack/frontend-api";
import { pluginMetadata } from "@checkstack/healthcheck-common";
import {
  healthMetricsDataSourceSpec,
  healthStatusDataSourceSpec,
} from "@checkstack/healthcheck-common";

const ext = extensionScope({ plugin: pluginMetadata });
const HEALTH_METRICS = healthMetricsDataSourceSpec.dataSourceId;
const HEALTH_STATUS = healthStatusDataSourceSpec.dataSourceId;

/** Health check panels of the dashboards "Service overview" starter template. */
export const healthcheckOverviewTemplatePanels = ext.metadata(
  DashboardTemplatePanelsSlot,
  {
    id: "dashboard.template.overview",
    metadata: {
      templateId: "overview",
      panels: [
        {
          id: "p-status",
          type: "dashboards.status",
          title: "Health checks",
          gridPos: { x: 0, y: 0, w: 8, h: 8 },
          queries: [
            {
              refId: "A",
              dataSourceId: HEALTH_STATUS,
              query: { includeSystemRow: true },
              hidden: false,
            },
          ],
          options: { layout: "list" },
        },
        {
          id: "p-success",
          type: "dashboards.stat",
          title: "Success rate",
          gridPos: { x: 8, y: 0, w: 4, h: 4 },
          queries: [
            {
              refId: "A",
              dataSourceId: HEALTH_METRICS,
              query: { metric: "successRate" },
              hidden: false,
            },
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
            {
              refId: "A",
              dataSourceId: HEALTH_METRICS,
              query: { metric: "failures" },
              hidden: false,
            },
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
          id: "p-latency",
          type: "dashboards.timeseries",
          title: "Latency",
          gridPos: { x: 0, y: 8, w: 24, h: 9 },
          queries: [
            {
              refId: "A",
              dataSourceId: HEALTH_METRICS,
              query: { metric: "latencyAvg" },
              legend: "avg {{name}}",
              hidden: false,
            },
            {
              refId: "B",
              dataSourceId: HEALTH_METRICS,
              query: { metric: "latencyP95" },
              legend: "p95 {{name}}",
              hidden: false,
            },
          ],
          options: { unit: "ms", style: "line", legend: "bottom" },
        },
      ],
    },
  },
);
