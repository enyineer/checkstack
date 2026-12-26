import { Versioned } from "@checkstack/common";
import { z } from "zod";
import {
  defineDashboardDataSourceSpec,
  type DashboardDataSourceSpec,
  type Panel,
} from "@checkstack/dashboards-common";
import {
  CORE_DASHBOARD_WIDGETS,
  createBuildingBlocksRegistry,
  type BuildingBlocksRegistry,
} from "../building-blocks";

const MetricQuerySchema = z.object({
  streamId: z.string().default(""),
  metricName: z.string().default(""),
  aggregation: z.enum(["avg", "rate"]).default("avg"),
});

/** A registry with one metric-like data source and the core widgets. */
export function testRegistry(): BuildingBlocksRegistry {
  const registry = createBuildingBlocksRegistry();
  const spec = defineDashboardDataSourceSpec({
    plugin: { pluginId: "metricstream" },
    id: "metric",
    label: "Metrics",
    description: "Metric time series",
    produces: ["timeseries"],
    query: new Versioned({ version: 1, schema: MetricQuerySchema }),
    requiredFields: ["streamId", "metricName"],
    requiredCapabilities: ["metricstream.view"],
    ai: {
      useFor: "metrics",
      howToFill: "streamId from {{tool:metricstream.listStreamsForSystem}}.",
      exampleQuery: { streamId: "s1", metricName: "cpu", aggregation: "avg" },
      visualizations: ["dashboards.timeseries"],
    },
  });
  registry.registerDataSource({
    ...spec,
    query: spec.query as unknown as DashboardDataSourceSpec["query"],
    requiredFields: [...spec.requiredFields],
  });
  for (const widget of CORE_DASHBOARD_WIDGETS) registry.registerWidget(widget);
  return registry;
}

/** A valid time-series panel at `gridPos`. */
export function metricPanel({
  id,
  gridPos = { x: 0, y: 0, w: 12, h: 8 },
  query = { streamId: "s1", metricName: "cpu" },
}: {
  id: string;
  gridPos?: Panel["gridPos"];
  query?: Record<string, unknown>;
}): Panel {
  return {
    id,
    type: "dashboards.timeseries",
    title: "CPU",
    gridPos,
    queries: [
      { refId: "A", dataSourceId: "metricstream.metric", query, hidden: false },
    ],
    options: {},
  };
}
