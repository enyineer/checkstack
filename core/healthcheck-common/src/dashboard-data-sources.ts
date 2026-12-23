import { Versioned } from "@checkstack/common";
import { z } from "zod";
import { defineDashboardDataSourceSpec } from "@checkstack/dashboards-common";
import { healthcheckCapabilities } from "./capabilities";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Dashboard data sources of the health-check plugin. Shared by the frontend
 * (renders them) and the backend (describes them to AI agents and validates
 * drafted panels).
 */

export const HEALTH_METRICS = [
  "latencyAvg",
  "latencyP95",
  "latencyMax",
  "latencyMin",
  "successRate",
  "runCount",
  "failures",
] as const;

export const HealthMetricSchema = z.enum(HEALTH_METRICS);
export type HealthMetric = z.infer<typeof HealthMetricSchema>;

export const HealthMetricsQuerySchema = z.object({
  /** "" = every check assigned to the dashboard's system. */
  configurationId: z.string().default(""),
  metric: HealthMetricSchema.default("latencyAvg"),
  /** Restrict to one environment; omitted = all environments. */
  environmentId: z.string().optional(),
});
export type HealthMetricsQuery = z.infer<typeof HealthMetricsQuerySchema>;

/** `healthcheck.metrics`: latency / success rate / run counts over time. */
export const healthMetricsDataSourceSpec =
  defineDashboardDataSourceSpec<HealthMetricsQuery>({
    plugin: pluginMetadata,
    id: "metrics",
    label: "Health check metrics",
    description:
      "Latency, success rate and run counts of the system's health checks over time",
    produces: ["timeseries"],
    query: new Versioned({ version: 1, schema: HealthMetricsQuerySchema }),
    requiredFields: [],
    requiredCapabilities: [healthcheckCapabilities.viewStatus.id],
    ai: {
      useFor:
        "Latency, availability (successRate) and failures of a system's health checks. The first thing to chart for almost any system.",
      howToFill:
        `metric: one of ${HEALTH_METRICS.join(", ")} (latency* in ms, successRate in %, runCount and failures are counts). ` +
        "configurationId: \"\" charts every check of the system (one series each); to chart one check, find its id with {{tool:healthcheck.listSystemChecks}}. " +
        "environmentId: omit for all environments; ids come from {{tool:catalog.listSystemEnvironments}}.",
      exampleQuery: { configurationId: "", metric: "latencyAvg" },
      visualizations: ["dashboards.timeseries", "dashboards.stat", "dashboards.gauge", "dashboards.bargauge"],
    },
  });

export const HealthStatusQuerySchema = z.object({
  /** Prepend the system's rolled-up status as a "System" row. */
  includeSystemRow: z.boolean().default(true),
});
export type HealthStatusQuery = z.infer<typeof HealthStatusQuerySchema>;

/** `healthcheck.status`: current status of the system and each check. */
export const healthStatusDataSourceSpec =
  defineDashboardDataSourceSpec<HealthStatusQuery>({
    plugin: pluginMetadata,
    id: "status",
    label: "Health check status",
    description: "Current health of the system and each of its checks",
    produces: ["table"],
    query: new Versioned({ version: 1, schema: HealthStatusQuerySchema }),
    requiredFields: [],
    requiredCapabilities: [healthcheckCapabilities.viewStatus.id],
    ai: {
      useFor:
        "The current up/degraded/down state of a system and each of its checks, as colored tiles. A good top-left panel.",
      howToFill:
        "No ids needed: it reads the checks of the panel's system. includeSystemRow adds a rolled-up \"System\" tile first.",
      exampleQuery: { includeSystemRow: true },
      visualizations: ["dashboards.status", "dashboards.table"],
    },
  });
