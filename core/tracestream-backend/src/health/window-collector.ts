import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
/**
 * `trace-window` collector: the primary way to assert on a trace stream. It
 * reads pre-aggregated span (op-bucket minute tier) + trace (summary index)
 * counts over a complete-minute window and exposes them as numeric, assertable,
 * chart-annotated metrics. Mirrors logstream's window-metrics collector.
 *
 * Collector rule: a read FAILURE (our own storage unreachable) throws and is
 * mapped by the executor to a transport failure. A zero count, a silent stream,
 * or a huge error count are METRICS - assertions (and the anomaly engine) decide
 * health, never the collector.
 */

import { field } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  mergeAverage,
  mergeMinMax,
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  type CollectorRunContext,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultSchema,
  computeWindowBounds,
  MIN_WINDOW_SECONDS,
} from "@checkstack/healthcheck-common";
import {
  tracestreamTransportPlugin,
  type TraceStreamHealthClient,
} from "./strategy";
import { buildTraceWindowMetrics, type TraceWindowResult } from "./window";

export const TRACE_WINDOW_COLLECTOR_ID = "trace-window";

// ============================================================================
// CONFIG
// ============================================================================

const traceWindowConfigSchema = z.object({
  // Stored in seconds (unchanged); edited as a duration. The 1m minimum is
  // MIN_WINDOW_SECONDS and the 24h maximum the window cap.
  windowSeconds: field
    .duration({
      label: "Window",
      description:
        "Window to evaluate, in seconds (floored to whole minutes; min 60). Defaults to the check interval.",
      storedAs: "s",
      presets: ["5m", "15m", "1h", "24h"],
      min: "1m",
      max: "24h",
    })
    .int()
    .optional(),
});

export type TraceWindowConfig = z.infer<typeof traceWindowConfigSchema>;

// ============================================================================
// RESULT
// ============================================================================

// error counts enable anomaly detection with `lower-is-better`: fewer is better,
// so an UPWARD spike is the anomaly. Volume-dependent counts (span/trace totals)
// stay chart-only to avoid alerting on traffic swings.
const traceWindowResultSchema = healthResultSchema({
  spanCount: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Spans",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }).describe(
    "Service-labeled spans over the window (the operation-metric population).",
  ),
  traceCount: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Traces",
    "x-chart-priority": 45,
    "x-anomaly-enabled": false,
  }).describe("Traces whose start fell within the evaluation window."),
  errorSpanCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Error spans",
    "x-chart-priority": 10,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-min-absolute-delta": 3,
  }).describe("Error spans over the window (0 when none)."),
  errorTraceCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Error traces",
    "x-chart-priority": 12,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-min-absolute-delta": 1,
  }).describe("Traces with any error span over the window (0 when none)."),
  errorRatePerMinute: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Error rate",
    "x-chart-unit": "/min",
    "x-chart-priority": 15,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-min-absolute-delta": 1,
  }).describe(
    "Error spans per minute, averaged over the whole-minute window.",
  ),
  secondsSinceLastSpan: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Seconds since last span",
    "x-chart-unit": "s",
    "x-chart-priority": 30,
    // Absence is asserted directly (e.g. `secondsSinceLastSpan < 600`), not
    // learned as an anomaly - the value grows unboundedly during silence.
    "x-anomaly-enabled": false,
  }).describe(
    "Whole seconds since the stream last received any span; counts from stream " +
      "creation when the stream has never received a span (not a sentinel), so " +
      "an absence assertion like `secondsSinceLastSpan < 600` is meaningful from creation.",
  ),
});

export type TraceWindowResultShape = z.infer<typeof traceWindowResultSchema>;

// ============================================================================
// AGGREGATION
// ============================================================================

// Each run reads an independent window sample, so bucket aggregation AVERAGES
// the samples (never sums - a raw sum would scale with how many evaluation runs
// land in the bucket). Freshness folds as a min/max range.
const traceWindowAggregatedFields = {
  avgSpanCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg spans",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  avgTraceCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg traces",
    "x-chart-priority": 45,
    "x-anomaly-enabled": false,
  }),
  avgErrorSpanCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg error spans",
    "x-chart-priority": 10,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-min-absolute-delta": 3,
  }),
  avgErrorTraceCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg error traces",
    "x-chart-priority": 12,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-min-absolute-delta": 1,
  }),
  avgErrorRatePerMinute: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg error rate",
    "x-chart-unit": "/min",
    "x-chart-priority": 15,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-min-absolute-delta": 1,
  }),
  secondsSinceLastSpan: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Seconds since last span",
    "x-chart-unit": "s",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }),
};

export type TraceWindowAggregatedResult = InferAggregatedResult<
  typeof traceWindowAggregatedFields
>;

/** Resolve the effective window seconds (config override or check interval). */
function resolveWindowSeconds({
  config,
  runContext,
}: {
  config: TraceWindowConfig;
  runContext?: CollectorRunContext;
}): { windowSeconds: number | undefined; intervalSeconds: number } {
  const intervalSeconds =
    runContext?.check.intervalSeconds ?? MIN_WINDOW_SECONDS;
  return { windowSeconds: config.windowSeconds, intervalSeconds };
}

// ============================================================================
// COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const traceWindowResultContract = defineCollectorResult({
  schema: traceWindowResultSchema,
  assertable: {
    spanCount: { label: "Spans", symptom: "had an unexpected number of spans", kind: "number" },
    traceCount: { label: "Traces", symptom: "had an unexpected number of traces", kind: "number" },
    errorSpanCount: { label: "Error spans", symptom: "had error spans", kind: "number" },
    errorTraceCount: { label: "Error traces", symptom: "had error traces", kind: "number" },
    errorRatePerMinute: { label: "Error rate", symptom: "had a high error rate", kind: "number", unit: "/min" },
    secondsSinceLastSpan: { label: "Time since last span", symptom: "stopped receiving spans", kind: "duration", unit: "s" },
  },
});

export class TraceWindowCollector
  implements
    CollectorStrategy<
      TraceStreamHealthClient,
      TraceWindowConfig,
      TraceWindowResultShape,
      typeof traceWindowAggregatedFields
    >
{
  id = TRACE_WINDOW_COLLECTOR_ID;
  label = "Window metrics";
  instanceNoun = { singular: "trace window", plural: "trace windows" };
  description =
    "Windowed trace span + error metrics for a stream";

  supportedPlugins = [tracestreamTransportPlugin];

  config = new Versioned({ version: 1, schema: traceWindowConfigSchema });
  result = new Versioned({ version: 1, schema: traceWindowResultSchema });
  resultContract = traceWindowResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: traceWindowAggregatedFields,
  });

  /** Injectable clock so the complete-minute window is deterministic in tests. */
  constructor(private readonly now: () => Date = () => new Date()) {}

  async execute({
    config,
    client,
    runContext,
  }: {
    config: TraceWindowConfig;
    client: TraceStreamHealthClient;
    pluginId: string;
    runContext?: CollectorRunContext;
  }): Promise<CollectorResult<TraceWindowResultShape>> {
    const now = this.now();
    const { windowSeconds, intervalSeconds } = resolveWindowSeconds({
      config,
      runContext,
    });
    const { from, readTo, windowMinutes } = computeWindowBounds({
      now,
      windowSeconds,
      intervalSeconds,
    });

    const { reader } = client;
    // Count reads span `[from, readTo)` - the complete-minute window PLUS the
    // in-progress minute - so a burst seconds into the current minute is
    // reflected immediately (see WindowBounds). Any REJECTION propagates as a
    // transport failure (storage could not answer); zero rows are a metric.
    const [spanTotals, traceTotals, lastReceivedAt] = await Promise.all([
      reader.readWindowSpanTotals({ from, to: readTo }),
      reader.readWindowTraceTotals({ since: from }),
      reader.readLastReceivedAt(),
    ]);

    const result: TraceWindowResult = buildTraceWindowMetrics({
      spanTotals,
      traceTotals,
      now,
      lastReceivedAt,
      streamCreatedAt: reader.streamCreatedAt,
      windowMinutes,
    });

    return { result };
  }

  mergeResult(
    { existing, run: newRun }: { existing: TraceWindowAggregatedResult | undefined; run: HealthCheckRunForAggregation<TraceWindowResultShape> },
  ): TraceWindowAggregatedResult {
    const m = newRun.metadata;
    return {
      avgSpanCount: mergeAverage({ existing: existing?.avgSpanCount, value: m?.spanCount }),
      avgTraceCount: mergeAverage({ existing: existing?.avgTraceCount, value: m?.traceCount }),
      avgErrorSpanCount: mergeAverage(
        { existing: existing?.avgErrorSpanCount, value: m?.errorSpanCount },
      ),
      avgErrorTraceCount: mergeAverage(
        { existing: existing?.avgErrorTraceCount, value: m?.errorTraceCount },
      ),
      avgErrorRatePerMinute: mergeAverage(
        { existing: existing?.avgErrorRatePerMinute, value: m?.errorRatePerMinute },
      ),
      secondsSinceLastSpan: mergeMinMax(
        { existing: existing?.secondsSinceLastSpan, value: m?.secondsSinceLastSpan },
      ),
    };
  }
}
