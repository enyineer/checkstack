import { z } from "zod";
import {
  defineDashboardDataSourceSpec,
  type DataSourceQuery,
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
    pluginMetadata: { pluginId: "metricstream" },
    id: "metric",
    label: "Metrics",
    description: "Metric time series",
    produces: ["timeseries"],
    querySchema: MetricQuerySchema,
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
    querySchema: spec.querySchema as z.ZodType<DataSourceQuery>,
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
