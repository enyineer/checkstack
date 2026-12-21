import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  VersionedAggregated,
  aggregatedAverage,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultSchema,
} from "@checkstack/healthcheck-common";
import {
  containerTransportPlugin,
  type ContainerTransportClient,
} from "@checkstack/healthcheck-container-common";

// ============================================================================
// CONFIG
// ============================================================================

const statsConfigSchema = z.object({});

export type ContainerStatsConfig = z.infer<typeof statsConfigSchema>;

// ============================================================================
// RESULT
// ============================================================================

const statsResultSchema = healthResultSchema({
  cpuPercent: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "CPU",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-chart-priority": 10,
  }).optional(),
  memoryPercent: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Memory",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-chart-priority": 20,
  }).optional(),
  memoryUsageBytes: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Memory usage",
    "x-chart-unit": "bytes",
    // Redundant with memoryPercent for alerting; chartable, anomaly off.
    "x-anomaly-enabled": false,
    "x-chart-priority": 80,
  }).optional(),
  memoryLimitBytes: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Memory limit",
    "x-chart-unit": "bytes",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }).optional(),
});

export type ContainerStatsResult = z.infer<typeof statsResultSchema>;

const statsAggregatedFields = {
  avgCpuPercent: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg CPU",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-chart-priority": 10,
  }),
  avgMemoryPercent: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg memory",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-chart-priority": 20,
  }),
};

export type ContainerStatsAggregatedResult = InferAggregatedResult<
  typeof statsAggregatedFields
>;

// ============================================================================
// COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const statsResultContract = defineCollectorResult({
  schema: statsResultSchema,
  assertable: {
    cpuPercent: { label: "CPU", symptom: "is using too much CPU", kind: "percent", unit: "%" },
    memoryPercent: { label: "Memory", symptom: "is using too much memory", kind: "percent", unit: "%" },
    memoryUsageBytes: { label: "Memory usage", symptom: "is using too much memory", kind: "bytes", unit: "bytes" },
    memoryLimitBytes: { label: "Memory limit", symptom: "has an unexpected memory limit", kind: "bytes", unit: "bytes" },
  },
  defaults: [
    { field: "memoryPercent", operator: "lessThan", value: 90, expectedType: "number", severity: "degraded" },
  ],
});

export class ContainerStatsCollector
  implements
    CollectorStrategy<
      ContainerTransportClient,
      ContainerStatsConfig,
      ContainerStatsResult,
      typeof statsAggregatedFields
    >
{
  id = "container-stats";
  label = "Container stats";
  instanceNoun = { singular: "container", plural: "containers" };
  description = "CPU and memory usage of the container";

  supportedPlugins = [containerTransportPlugin];

  allowMultiple = false;

  config = new Versioned({ version: 1, schema: statsConfigSchema });
  result = new Versioned({ version: 1, schema: statsResultSchema });
  resultContract = statsResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: statsAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: ContainerStatsConfig;
    client: ContainerTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<ContainerStatsResult>> {
    const response = await client.exec({ type: "stats" });
    if (response.type !== "stats") {
      return { result: {} };
    }

    return {
      result: {
        cpuPercent: response.cpuPercent,
        memoryPercent: response.memoryPercent,
        memoryUsageBytes: response.memoryUsageBytes,
        memoryLimitBytes: response.memoryLimitBytes,
      },
    };
  }

  mergeResult(
    { existing, run }: { existing: ContainerStatsAggregatedResult | undefined; run: HealthCheckRunForAggregation<ContainerStatsResult> },
  ): ContainerStatsAggregatedResult {
    const metadata = run.metadata;
    return {
      avgCpuPercent: mergeAverage(
        { existing: existing?.avgCpuPercent, value: metadata?.cpuPercent },
      ),
      avgMemoryPercent: mergeAverage(
        { existing: existing?.avgMemoryPercent, value: metadata?.memoryPercent },
      ),
    };
  }
}
