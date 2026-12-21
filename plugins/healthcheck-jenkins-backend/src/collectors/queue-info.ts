import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  mergeAverage,
  mergeMinMax,
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import { healthResultNumber } from "@checkstack/healthcheck-common";
import {
  jenkinsTransportPlugin,
  type JenkinsTransportClient,
} from "../transport-client";

// ============================================================================
// CONFIGURATION SCHEMA
// ============================================================================

const queueInfoConfigSchema = z.object({});

export type QueueInfoConfig = z.infer<typeof queueInfoConfigSchema>;

// ============================================================================
// RESULT SCHEMAS
// ============================================================================

const queueInfoResultSchema = z.object({
  queueLength: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Queue length",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 4,
    "x-anomaly-min-absolute-delta": 1,
    "x-anomaly-min-relative-delta": 0.25,
    "x-chart-priority": 10,
  }),
  // Spiky sub-counts of the queue that sit on a near-zero baseline and flip
  // with normal scheduling. Off by default to avoid alert fatigue; overall
  // queue depth and wait times carry the saturation signal.
  blockedCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Blocked items",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  buildableCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Buildable items",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  stuckCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Stuck items",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
  }),
  oldestWaitingMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Oldest wait time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 20,
  }),
  avgWaitingMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Avg wait time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 30,
  }),
});

export type QueueInfoResult = z.infer<typeof queueInfoResultSchema>;

// Aggregated result fields definition
const queueInfoAggregatedFields = {
  avgQueueLength: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg queue length",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 10,
  }),
  // Bucket maximum captures transient queue spikes that are normal under
  // bursty CI load; alerting on it produces noise. Average queue length is
  // the stable saturation signal.
  maxQueueLength: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max queue length",
    "x-anomaly-enabled": false,
    "x-chart-priority": 90,
    "x-chart-good-direction": "down",
  }),
  avgWaitTime: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg wait time",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 50,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 20,
  }),
};

// Type inferred from field definitions
export type QueueInfoAggregatedResult = InferAggregatedResult<
  typeof queueInfoAggregatedFields
>;

// ============================================================================
// QUEUE INFO COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const queueInfoResultContract = defineCollectorResult({
  schema: queueInfoResultSchema,
  assertable: {
    queueLength: { label: "Queue length", symptom: "has a long queue", kind: "number" },
    blockedCount: { label: "Blocked items", symptom: "has blocked items", kind: "number" },
    buildableCount: { label: "Buildable items", symptom: "has an unexpected number of buildable items", kind: "number" },
    stuckCount: { label: "Stuck items", symptom: "has stuck items", kind: "number" },
    oldestWaitingMs: { label: "Oldest wait time", symptom: "has an item waiting too long", kind: "duration", unit: "ms" },
    avgWaitingMs: { label: "Average wait time", symptom: "has a long average wait", kind: "duration", unit: "ms" },
  },
  defaults: [
    { field: "stuckCount", operator: "equals", value: 0, expectedType: "number", severity: "degraded" },
  ],
});

/**
 * Collector for Jenkins build queue.
 * Monitors queue length and wait times.
 */
export class QueueInfoCollector implements CollectorStrategy<
  JenkinsTransportClient,
  QueueInfoConfig,
  QueueInfoResult,
  typeof queueInfoAggregatedFields
> {
  id = "queue-info";
  label = "Queue info";
  instanceNoun = { singular: "queue", plural: "queues" };
  description = "Monitor Jenkins build queue length and wait times";

  supportedPlugins = [jenkinsTransportPlugin];

  config = new Versioned({ version: 1, schema: queueInfoConfigSchema });
  result = new Versioned({ version: 1, schema: queueInfoResultSchema });
  resultContract = queueInfoResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: queueInfoAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: QueueInfoConfig;
    client: JenkinsTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<QueueInfoResult>> {
    const response = await client.exec({
      path: "/queue/api/json",
      query: {
        tree: "items[id,why,stuck,blocked,buildable,inQueueSince]",
      },
    });

    if (response.error) {
      return {
        result: {
          queueLength: 0,
          blockedCount: 0,
          buildableCount: 0,
          stuckCount: 0,
          oldestWaitingMs: 0,
          avgWaitingMs: 0,
        },
        error: response.error,
      };
    }

    const data = response.data as {
      items?: Array<{
        id?: number;
        why?: string;
        stuck?: boolean;
        blocked?: boolean;
        buildable?: boolean;
        inQueueSince?: number;
      }>;
    };

    const items = data.items || [];
    const now = Date.now();

    let blockedCount = 0;
    let buildableCount = 0;
    let stuckCount = 0;
    const waitTimes: number[] = [];

    for (const item of items) {
      if (item.blocked) blockedCount++;
      if (item.buildable) buildableCount++;
      if (item.stuck) stuckCount++;

      if (item.inQueueSince) {
        waitTimes.push(now - item.inQueueSince);
      }
    }

    const oldestWaitingMs = waitTimes.length > 0 ? Math.max(...waitTimes) : 0;
    const avgWaitingMs =
      waitTimes.length > 0
        ? Math.round(waitTimes.reduce((a, b) => a + b, 0) / waitTimes.length)
        : 0;

    const result: QueueInfoResult = {
      queueLength: items.length,
      blockedCount,
      buildableCount,
      stuckCount,
      oldestWaitingMs,
      avgWaitingMs,
    };

    return {
      result,
    };
  }

  mergeResult(
    { existing, run }: { existing: QueueInfoAggregatedResult | undefined; run: HealthCheckRunForAggregation<QueueInfoResult> },
  ): QueueInfoAggregatedResult {
    const metadata = run.metadata;

    return {
      avgQueueLength: mergeAverage(
        { existing: existing?.avgQueueLength, value: metadata?.queueLength },
      ),
      maxQueueLength: mergeMinMax(
        { existing: existing?.maxQueueLength, value: metadata?.queueLength },
      ),
      avgWaitTime: mergeAverage({ existing: existing?.avgWaitTime, value: metadata?.avgWaitingMs }),
    };
  }
}
