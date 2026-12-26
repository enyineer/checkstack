import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { defineDashboardDataSourceSpec } from "@checkstack/dashboards-common";
import { metricstreamCapabilities } from "./capabilities";
import { pluginMetadata } from "./plugin-metadata";
import {
  MAX_GROUP_BY_VALUES,
  MAX_LABEL_CHARS,
  MAX_LABEL_FILTERS,
  METRIC_AGGREGATIONS,
  type MetricAggregation,
} from "./schemas";

/**
 * The `metricstream.metric` dashboard data source, shared by the frontend
 * (renders it) and the backend (describes it to AI agents, validates drafts).
 */

export const METRIC_AGGREGATION_LABELS: Record<MetricAggregation, string> = {
  avg: "Average",
  sum: "Sum",
  min: "Min",
  max: "Max",
  last: "Last",
  count: "Sample count",
  rate: "Rate (per second)",
};

/**
 * A label filter row as stored in a panel. The key may be empty while the user
 * is still filling the row in; incomplete rows are dropped at query time.
 */
export const MetricQueryLabelFilterSchema = z.object({
  key: z.string().max(MAX_LABEL_CHARS).default(""),
  value: z.string().max(MAX_LABEL_CHARS).default(""),
});

export const MetricQuerySchema = z.object({
  streamId: z.string().default(""),
  metricName: z.string().default(""),
  labelFilters: z
    .array(MetricQueryLabelFilterSchema)
    .max(MAX_LABEL_FILTERS)
    .default([]),
  aggregation: z.enum(METRIC_AGGREGATIONS).default("avg"),
  /** Label key to split series by; `""` = one aggregate series. */
  groupBy: z.string().max(MAX_LABEL_CHARS).default(""),
});
export type MetricQuery = z.infer<typeof MetricQuerySchema>;

/** `metricstream.metric`: a metric from a linked metric stream over time. */
export const metricDataSourceSpec = defineDashboardDataSourceSpec<MetricQuery>({
  plugin: pluginMetadata,
  id: "metric",
  label: "Metrics",
  description: "Time series from a metric stream linked to this system",
  produces: ["timeseries"],
  query: new Versioned({ version: 1, schema: MetricQuerySchema }),
  requiredFields: ["streamId", "metricName"],
  requiredCapabilities: [metricstreamCapabilities.view.id],
  ai: {
    useFor:
      "Application and infrastructure metrics (request rate, CPU, queue depth, ...) a system exports over OTLP or Prometheus scrape.",
    howToFill:
      "streamId: a metric stream linked to the system, from {{tool:metricstream.listStreamsForSystem}}. " +
      "metricName: an exact name from {{tool:metricstream.listMetricNames}} (pass the streamId). " +
      `aggregation: one of ${METRIC_AGGREGATIONS.join(", ")}; use "rate" for monotonic counters (e.g. *_total), "avg" for gauges. ` +
      `groupBy: a label key from {{tool:metricstream.listLabelKeys}} to split into one series per value (with more than ${MAX_GROUP_BY_VALUES} values: the largest ${MAX_GROUP_BY_VALUES - 1} and one "Other" series with the rest), or "" for one series. ` +
      "labelFilters: [{ key, value }] narrows the series; values come from {{tool:metricstream.listLabelValues}}.",
    exampleQuery: {
      streamId: "<metric stream id>",
      metricName: "http_server_requests_total",
      labelFilters: [],
      aggregation: "rate",
      groupBy: "",
    },
    visualizations: ["dashboards.timeseries", "dashboards.stat", "dashboards.bargauge", "dashboards.gauge"],
  },
});
