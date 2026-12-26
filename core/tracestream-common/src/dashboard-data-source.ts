import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { defineDashboardDataSourceSpec } from "@checkstack/dashboards-common";
import { tracestreamCapabilities } from "./capabilities";
import { pluginMetadata } from "./plugin-metadata";

/**
 * The `tracestream.traces` dashboard data source, shared by the frontend
 * (renders it) and the backend (describes it to AI agents, validates drafts).
 */

export const TRACES_QUERY_MODES = [
  "throughput",
  "errors",
  "errorRate",
  "latency",
  "traces",
] as const;
export type TracesQueryMode = (typeof TRACES_QUERY_MODES)[number];

export const TRACES_MODE_LABELS: Record<TracesQueryMode, string> = {
  throughput: "Throughput (spans/min)",
  errors: "Errors",
  errorRate: "Error rate",
  latency: "Latency (avg / p95 / max)",
  traces: "Trace list",
};

export const TRACES_MAX_LIMIT = 100;

/** Stored query of the `tracestream.traces` dashboard data source. */
export const TracesQuerySchema = z.object({
  streamId: z.string().default(""),
  mode: z.enum(TRACES_QUERY_MODES).default("throughput"),
  serviceName: z.string().default(""),
  spanName: z.string().default(""),
  onlyErrors: z.boolean().default(false),
  limit: z.number().int().min(1).max(TRACES_MAX_LIMIT).default(50),
});
export type TracesQuery = z.infer<typeof TracesQuerySchema>;

/** `tracestream.traces`: span throughput, errors, latency or a trace list. */
export const tracesDataSourceSpec = defineDashboardDataSourceSpec<TracesQuery>({
  plugin: pluginMetadata,
  id: "traces",
  label: "Traces",
  description:
    "Throughput, errors, error rate, latency or a trace list from a linked trace stream",
  produces: ["timeseries", "table"],
  query: new Versioned({ version: 1, schema: TracesQuerySchema }),
  requiredFields: ["streamId"],
  requiredCapabilities: [tracestreamCapabilities.view.id],
  ai: {
    useFor:
      "Request rate, error rate and latency of a traced service (RED metrics), or a list of recent (error) traces.",
    howToFill:
      "streamId: a trace stream linked to the system, from {{tool:tracestream.listStreamsForSystem}}. " +
      `mode: ${TRACES_QUERY_MODES.join(", ")} (traces = a table of recent traces; the rest are time series). ` +
      "serviceName: \"\" for all, or a name from {{tool:tracestream.listServices}}. spanName: \"\" for all, or an operation from {{tool:tracestream.listOperations}}. " +
      `onlyErrors: true to keep only failed spans. limit: rows in traces mode (1-${TRACES_MAX_LIMIT}).`,
    exampleQuery: {
      streamId: "<trace stream id>",
      mode: "latency",
      serviceName: "",
      spanName: "",
      onlyErrors: false,
      limit: 50,
    },
    visualizations: ["dashboards.timeseries", "dashboards.stat", "dashboards.table"],
  },
});
