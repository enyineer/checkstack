import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { defineDashboardDataSourceSpec } from "@checkstack/dashboards-common";
import { logstreamCapabilities } from "./capabilities";
import { pluginMetadata } from "./plugin-metadata";
import { SeverityBandSchema } from "./schemas";
import { SEVERITY_BANDS } from "./severity";

/**
 * The `logstream.logs` dashboard data source, shared by the frontend (renders
 * it) and the backend (describes it to AI agents, validates drafts).
 */

export const LOGS_QUERY_MODES = ["events", "volume", "patterns"] as const;
export type LogsQueryMode = (typeof LOGS_QUERY_MODES)[number];

export const LOGS_MODE_LABELS: Record<LogsQueryMode, string> = {
  events: "Log lines",
  volume: "Volume by severity",
  patterns: "Volume by pattern",
};

export const LOGS_MAX_LIMIT = 200;

/** Stored query of the `logstream.logs` dashboard data source. */
export const LogsQuerySchema = z.object({
  streamId: z.string().default(""),
  mode: z.enum(LOGS_QUERY_MODES).default("volume"),
  text: z.string().default(""),
  severityBands: z.array(SeverityBandSchema).default([]),
  limit: z.number().int().min(1).max(LOGS_MAX_LIMIT).default(100),
});
export type LogsQuery = z.infer<typeof LogsQuerySchema>;

/** `logstream.logs`: log lines and log volume of a linked log stream. */
export const logsDataSourceSpec = defineDashboardDataSourceSpec<LogsQuery>({
  plugin: pluginMetadata,
  id: "logs",
  label: "Logs",
  description:
    "Log lines, volume by severity, or volume by pattern from a linked log stream",
  produces: ["logs", "timeseries"],
  query: new Versioned({ version: 1, schema: LogsQuerySchema }),
  requiredFields: ["streamId"],
  requiredCapabilities: [logstreamCapabilities.view.id],
  ai: {
    useFor:
      "Error and warning volume over time (mode volume, bars), the noisiest log patterns (mode patterns), or the latest matching log lines (mode events, Logs visualization).",
    howToFill:
      "streamId: a log stream linked to the system, from {{tool:logstream.listStreamsForSystem}}. " +
      "mode: events (log lines -> dashboards.logs), volume (counts per severity -> dashboards.timeseries with style bars) or patterns (counts per pattern -> dashboards.timeseries). " +
      `severityBands: [] for all, or a subset of ${SEVERITY_BANDS.join(", ")} (e.g. ["error","fatal"] for an error panel). ` +
      `text: optional substring filter. limit: max lines in events mode (1-${LOGS_MAX_LIMIT}).`,
    exampleQuery: {
      streamId: "<log stream id>",
      mode: "volume",
      text: "",
      severityBands: ["error", "fatal"],
      limit: 100,
    },
    visualizations: ["dashboards.timeseries", "dashboards.logs", "dashboards.stat"],
  },
});
