import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  aggregatedRate,
  mergeAverage,
  mergeMinMax,
  mergeRate,
  type CollectorResult,
  type CollectorStrategy,
  type HealthCheckRunForAggregation,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultBoolean,
  healthResultJSONPath,
  healthResultNumber,
  healthResultSchema,
  healthResultString,
} from "@checkstack/healthcheck-common";
import { pushTransportPlugin, type PushTransportClient } from "./transport-client";

// ============================================================================
// CONFIG
// ============================================================================

/** The ping collector has no options: it reads the ping the job sent. */
const pingConfigSchema = z.object({});

export type PingConfig = z.infer<typeof pingConfigSchema>;

// ============================================================================
// RESULT
// ============================================================================

const pingResultSchema = healthResultSchema({
  status: healthResultString({
    "x-chart-type": "status",
    "x-chart-label": "Reported status",
    "x-anomaly-enabled": false,
  }),
  ok: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Job reported success",
    "x-chart-true-label": "ok",
    "x-chart-false-label": "failed",
    "x-chart-priority": 10,
    "x-chart-good-direction": "up",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "dominance",
  }),
  exitCode: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Exit code",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }).optional(),
  durationMs: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Job duration",
    "x-chart-unit": "ms",
    "x-chart-priority": 20,
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1000,
    "x-anomaly-min-relative-delta": 0.5,
  }).optional(),
  message: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Message",
    "x-anomaly-enabled": false,
  }).optional(),
  payload: healthResultJSONPath({ "x-ephemeral": true }).optional(),
  sincePreviousPingSeconds: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Time since previous call",
    "x-chart-unit": "s",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }).optional(),
});

export type PingResult = z.infer<typeof pingResultSchema>;

/** What a ping result means to a user: assertable fields and the default rule. */
export const pingResultContract = defineCollectorResult({
  schema: pingResultSchema,
  assertable: {
    status: {
      label: "Reported status",
      symptom: "reported a failure",
      kind: "enum",
      enumLabels: { ok: "Success", fail: "Failure" },
      description: "What the job reported: ok, or fail when it called /fail or exited non-zero.",
    },
    ok: { label: "Job reported success", symptom: "reported a failure", kind: "boolean" },
    exitCode: { label: "Exit code", symptom: "reported a failure code", kind: "number" },
    durationMs: { label: "Job duration", symptom: "ran too long", kind: "duration", unit: "ms" },
    message: { label: "Message", symptom: "reported an unexpected message", kind: "string" },
    payload: { label: "Payload (JSON)", symptom: "received an unexpected payload", kind: "json" },
    sincePreviousPingSeconds: {
      label: "Time since previous call",
      symptom: "has not called in on time",
      kind: "number",
      unit: "s",
    },
  },
  // A `fail` ping is a result, not a transport error: this default rule is what
  // turns it unhealthy.
  defaults: [{ field: "status", operator: "equals", value: "ok" }],
});

// ============================================================================
// AGGREGATE
// ============================================================================

const pingAggregatedFields = {
  successRate: aggregatedRate({
    "x-chart-type": "gauge",
    "x-chart-label": "Jobs reporting success",
    "x-chart-unit": "%",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "higher-is-better",
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 5,
    "x-chart-priority": 10,
  }),
  avgDurationMs: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg job duration",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-sensitivity": 2,
    "x-anomaly-confirmation-window": 3,
    "x-anomaly-min-absolute-delta": 1000,
    "x-anomaly-min-relative-delta": 0.5,
    "x-chart-priority": 20,
  }),
  maxDurationMs: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Max job duration",
    "x-chart-unit": "ms",
    "x-anomaly-enabled": false,
    "x-chart-priority": 30,
    "x-chart-good-direction": "down",
  }),
};

export type PingAggregatedResult = InferAggregatedResult<typeof pingAggregatedFields>;

// ============================================================================
// COLLECTOR
// ============================================================================

/**
 * Reads the ping a job sent. The run it belongs to is recorded when the ping
 * arrives (or when a deadline passes), never on a timer.
 */
export class PingCollector
  implements
    CollectorStrategy<
      PushTransportClient,
      PingConfig,
      PingResult,
      typeof pingAggregatedFields
    >
{
  id = "ping";
  label = "Job ping";
  instanceNoun = { singular: "job", plural: "jobs" };
  description =
    "What the job reported when it called Checkstack: status, exit code, duration, message and a small JSON payload.";

  supportedPlugins = [pushTransportPlugin];

  /** A reported failure is unhealthy even when no rule was ever configured. */
  defaultRulesWhenUnruled = true;

  config = new Versioned({ version: 1, schema: pingConfigSchema });
  result = new Versioned({ version: 1, schema: pingResultSchema });
  resultContract = pingResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: pingAggregatedFields,
  });

  async execute({
    client,
  }: {
    config: PingConfig;
    client: PushTransportClient;
    pluginId: string;
  }): Promise<CollectorResult<PingResult>> {
    const ping = await client.exec({});
    return {
      result: {
        status: ping.status,
        ok: ping.status === "ok",
        ...(ping.exitCode === undefined ? {} : { exitCode: ping.exitCode }),
        ...(ping.durationMs === undefined ? {} : { durationMs: ping.durationMs }),
        ...(ping.message === undefined ? {} : { message: ping.message }),
        ...(ping.payload === undefined ? {} : { payload: ping.payload }),
        ...(ping.sincePreviousPingSeconds === undefined
          ? {}
          : { sincePreviousPingSeconds: ping.sincePreviousPingSeconds }),
      },
    };
  }

  mergeResult({
    existing,
    run,
  }: {
    existing: PingAggregatedResult | undefined;
    run: HealthCheckRunForAggregation<PingResult>;
  }): PingAggregatedResult {
    const metadata = run.metadata;
    return {
      successRate: mergeRate({
        existing: existing?.successRate,
        success: metadata?.ok,
      }),
      avgDurationMs: mergeAverage({
        existing: existing?.avgDurationMs,
        value: metadata?.durationMs,
      }),
      maxDurationMs: mergeMinMax({
        existing: existing?.maxDurationMs,
        value: metadata?.durationMs,
      }),
    };
  }
}
