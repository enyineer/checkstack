import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeRate,
  mergeAverage,
  VersionedAggregated,
  aggregatedRate,
  aggregatedAverage,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultBoolean,
  healthResultSchema,
} from "@checkstack/healthcheck-common";
import {
  containerTransportPlugin,
  type ContainerTransportClient,
} from "@checkstack/healthcheck-container-common";

// ============================================================================
// CONFIG
// ============================================================================

const statusConfigSchema = z.object({});

export type ContainerStatusConfig = z.infer<typeof statusConfigSchema>;

// ============================================================================
// RESULT
// ============================================================================
//
// Every field is an assertable metric. A stopped or missing container is a
// COMPLETED inspect, never a collector failure - the operator asserts on
// `running` / `exists` / `state` to decide health.

const statusResultSchema = healthResultSchema({
  exists: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Exists",
    "x-chart-true-label": "present",
    "x-chart-false-label": "missing",
    "x-anomaly-enabled": false,
  }),
  running: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Running",
    "x-chart-true-label": "running",
    "x-chart-false-label": "stopped",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
    "x-chart-good-direction": "up",
  }).optional(),
  state: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "State",
    "x-anomaly-enabled": false,
  }).optional(),
  health: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Health",
    "x-anomaly-enabled": false,
  }).optional(),
  exitCode: healthResultNumber({
    "x-chart-type": "status",
    "x-chart-label": "Exit code",
    "x-anomaly-enabled": false,
  }).optional(),
  restartCount: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Restart count",
    // Cumulative and monotonic; charting a trend is useful, anomaly detection
    // on a monotonic counter is not meaningful.
    "x-anomaly-enabled": false,
    "x-chart-good-direction": "down",
  }).optional(),
  oomKilled: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "OOM killed",
    "x-chart-true-label": "oom-killed",
    "x-chart-false-label": "ok",
    "x-anomaly-enabled": false,
  }).optional(),
});

export type ContainerStatusResult = z.infer<typeof statusResultSchema>;

const statusAggregatedFields = {
  runningRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Running rate",
    "x-chart-unit": "%",
    // Legitimately dips during deploys/restarts; keep chartable, let assertions
    // own health so a rolling restart does not fire an anomaly alert.
    "x-anomaly-enabled": false,
  }),
  avgRestartCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg restart count",
    "x-anomaly-enabled": false,
    "x-chart-good-direction": "down",
  }),
};

export type ContainerStatusAggregatedResult = InferAggregatedResult<
  typeof statusAggregatedFields
>;

// ============================================================================
// COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const statusResultContract = defineCollectorResult({
  schema: statusResultSchema,
  assertable: {
    exists: { label: "Exists", symptom: "does not exist", kind: "boolean" },
    running: { label: "Running", symptom: "is not running", kind: "boolean" },
    state: { label: "State", symptom: "is in an unexpected state", kind: "enum", enumLabels: {"running": "Running", "exited": "Exited", "paused": "Paused", "restarting": "Restarting", "created": "Created", "dead": "Dead", "removing": "Removing"} },
    health: { label: "Health", symptom: "reports an unexpected health status", kind: "enum", enumLabels: {"healthy": "Healthy", "unhealthy": "Unhealthy", "starting": "Starting", "none": "No health check"} },
    exitCode: { label: "Exit code", symptom: "exited with an unexpected code", kind: "number" },
    restartCount: { label: "Restart count", symptom: "restarted too often", kind: "number" },
    oomKilled: { label: "OOM killed", symptom: "was killed for running out of memory", kind: "boolean" },
  },
  defaults: [
    { field: "running", operator: "isTrue" },
  ],
});

export class ContainerStatusCollector
  implements
    CollectorStrategy<
      ContainerTransportClient,
      ContainerStatusConfig,
      ContainerStatusResult,
      typeof statusAggregatedFields
    >
{
  id = "container-status";
  label = "Container status";
  instanceNoun = { singular: "container", plural: "containers" };
  description =
    "State, health, exit code and restart count of the container";

  supportedPlugins = [containerTransportPlugin];

  allowMultiple = false;

  config = new Versioned({ version: 1, schema: statusConfigSchema });
  result = new Versioned({ version: 1, schema: statusResultSchema });
  resultContract = statusResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: statusAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: ContainerStatusConfig;
    client: ContainerTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<ContainerStatusResult>> {
    const response = await client.exec({ type: "inspect" });
    if (response.type !== "inspect") {
      // Unreachable in practice (exec echoes the command type); keep the
      // narrow exhaustive without a cast.
      return { result: { exists: false } };
    }

    return {
      result: {
        exists: response.exists,
        running: response.running,
        state: response.state,
        health: response.health,
        exitCode: response.exitCode,
        restartCount: response.restartCount,
        oomKilled: response.oomKilled,
      },
    };
  }

  mergeResult(
    { existing, run }: { existing: ContainerStatusAggregatedResult | undefined; run: HealthCheckRunForAggregation<ContainerStatusResult> },
  ): ContainerStatusAggregatedResult {
    const metadata = run.metadata;
    return {
      runningRate: mergeRate({ existing: existing?.runningRate, success: metadata?.running ?? false }),
      avgRestartCount: mergeAverage(
        { existing: existing?.avgRestartCount, value: metadata?.restartCount },
      ),
    };
  }
}
