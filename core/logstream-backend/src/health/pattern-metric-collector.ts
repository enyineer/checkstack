import { z } from "zod";
import {
  MAX_RESOURCE_ID_CHARS,
  field,
  defineCollectorResult,
} from "@checkstack/common";
/**
 * `pattern-metric` collector: assert on the numeric `<*>` wildcard values of a
 * single Drain pattern - e.g. a template `response time <*>ms` whose variable at
 * position 0 is the latency, asserted as `maxValue < 50`. It reads the
 * pre-aggregated pattern-variable buckets (count/sum/min/max per minute) over
 * the same complete-minute window as `window-metrics`.
 *
 * Collector rule: a read failure throws (transport failure). A window with no
 * numeric samples is a METRIC, not an error: `sampleCount` reports 0 and the
 * value fields report 0 (healthcheck fields must be numbers, never null) - so
 * assert on `sampleCount > 0` alongside a value threshold to tell "no data"
 * apart from a genuine zero reading.
 */

import { Versioned, configString, configNumber } from "@checkstack/backend-api";
import {
  VersionedAggregated,
  aggregatedAverage,
  aggregatedMinMax,
  mergeAverage,
  mergeMinMax,
  quoteInstanceValue,
  type HealthCheckRunForAggregation,
  type CollectorResult,
  type CollectorStrategy,
  type CollectorRunContext,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import {
  healthResultNumber,
  healthResultString,
  healthResultSchema,
  computeWindowBounds,
  MIN_WINDOW_SECONDS,
} from "@checkstack/healthcheck-common";
import {
  LOGSTREAM_PATTERN_OPTIONS_RESOLVER,
  LOGSTREAM_VARIABLE_OPTIONS_RESOLVER,
} from "@checkstack/logstream-common";
import {
  logstreamTransportPlugin,
  type LogStreamHealthClient,
} from "./strategy";
import type { ResolvePatternTemplates } from "./pattern-templates";
import {
  buildPatternMetric,
  patternEvidence,
  type PatternMetricResult,
} from "./window";

export const PATTERN_METRIC_COLLECTOR_ID = "pattern-metric";

// ============================================================================
// CONFIG
// ============================================================================

const patternMetricConfigSchema = z.object({
  patternId: configString({
    "x-options-resolver": LOGSTREAM_PATTERN_OPTIONS_RESOLVER.id,
  })
    .min(1)
    .max(MAX_RESOURCE_ID_CHARS)
    .describe(
      "The log pattern (Drain template) whose numeric variable to evaluate. " +
        "Select the log stream under General first - this list offers the " +
        "patterns discovered on that stream.",
    ),
  variableIndex: configNumber({
    "x-options-resolver": LOGSTREAM_VARIABLE_OPTIONS_RESOLVER.id,
    // The variable picker resolves against the pattern chosen in the SAME
    // form; without this the options fetch runs once at mount (patternId
    // still empty) and never again, leaving the picker permanently empty.
    "x-depends-on": ["patternId"],
  })
    .int()
    .min(0)
    .max(1000)
    .describe(
      "Which standalone `<*>` wildcard of the pattern to aggregate (0-based, " +
        "left to right, counting only whole-word `<*>` tokens). A wildcard " +
        "embedded inside a word (e.g. `db-<*>`) keeps its surrounding text " +
        "and its value is never captured, so it cannot be aggregated and is " +
        "not offered here. The picker shows each position with its " +
        "surrounding template text and a few recent sample values - only " +
        "numeric samples are aggregated.",
    ),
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

export type PatternMetricConfig = z.infer<typeof patternMetricConfigSchema>;

// ============================================================================
// RESULT
// ============================================================================

// The value's UNIT is unknown to the platform - it is whatever the logged
// number means (ms, bytes, a count) - so these fields carry no anomaly
// detection (an anomaly direction cannot be assumed) and no unit annotation.
// Users assert against a threshold they know for the field.
const patternMetricResultSchema = healthResultSchema({
  avgValue: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Average value",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }).describe(
    "Mean of the pattern's numeric variable over the window. Unit is " +
      "domain-specific (whatever the logged number means). 0 when the window " +
      "had no numeric samples - assert on `sampleCount > 0` alongside.",
  ),
  minValue: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Minimum value",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }).describe(
    "Smallest numeric value over the window. 0 when there were no samples.",
  ),
  maxValue: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Maximum value",
    "x-chart-priority": 15,
    "x-anomaly-enabled": false,
  }).describe(
    "Largest numeric value over the window. 0 when there were no samples.",
  ),
  sampleCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Sample count",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }).describe(
    "How many numeric samples the window covered. 0 means the pattern matched " +
      "no line with a numeric value at this position - the value fields then " +
      "report 0, so guard value assertions with `sampleCount > 0`.",
  ),
  // Which pattern the run read, so the run names its check item. Optional, so
  // runs stored before it still parse.
  pattern: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Pattern",
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe("The pattern's template, `<*>` marking each variable part."),
});

export type PatternMetricResultShape = z.infer<
  typeof patternMetricResultSchema
>;

// ============================================================================
// AGGREGATION
// ============================================================================

// Each run reads an independent window sample, so the average folds by
// averaging and the extrema fold as a min/max range (never a sum, which would
// scale with how many evaluation runs land in the bucket).
const patternMetricAggregatedFields = {
  avgValue: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg value",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  minValue: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Value range (min)",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }),
  maxValue: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Value range (max)",
    "x-chart-priority": 15,
    "x-anomaly-enabled": false,
  }),
  avgSampleCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg sample count",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }),
};

export type PatternMetricAggregatedResult = InferAggregatedResult<
  typeof patternMetricAggregatedFields
>;

// ============================================================================
// COLLECTOR
// ============================================================================

/** What this result means to a user: assertable fields, default rules. */
export const patternMetricResultContract = defineCollectorResult({
  schema: patternMetricResultSchema,
  assertable: {
    avgValue: { label: "Average value", symptom: "had an unexpected average value", kind: "number" },
    minValue: { label: "Minimum value", symptom: "had an unexpected minimum value", kind: "number" },
    maxValue: { label: "Maximum value", symptom: "had an unexpected maximum value", kind: "number" },
    sampleCount: { label: "Sample count", symptom: "had an unexpected number of samples", kind: "number" },
    pattern: { label: "Pattern", symptom: "had an unexpected pattern", kind: "string" },
  },
});

export class PatternMetricCollector
  implements
    CollectorStrategy<
      LogStreamHealthClient,
      PatternMetricConfig,
      PatternMetricResultShape,
      typeof patternMetricAggregatedFields
    >
{
  id = PATTERN_METRIC_COLLECTOR_ID;
  label = "Pattern metric";
  instanceNoun = { singular: "pattern", plural: "patterns" };
  description =
    "Aggregate one log pattern's numeric `<*>` value over a window";

  supportedPlugins = [logstreamTransportPlugin];
  allowMultiple = true;

  config = new Versioned({ version: 1, schema: patternMetricConfigSchema });
  result = new Versioned({ version: 1, schema: patternMetricResultSchema });
  resultContract = patternMetricResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: patternMetricAggregatedFields,
  });

  constructor(
    private readonly now: () => Date = () => new Date(),
    /** Batch-resolves a pattern id to its template (old-run naming). */
    private readonly resolvePatternTemplates?: ResolvePatternTemplates,
  ) {}

  async execute({
    config,
    client,
    runContext,
  }: {
    config: PatternMetricConfig;
    client: LogStreamHealthClient;
    pluginId: string;
    runContext?: CollectorRunContext;
  }): Promise<CollectorResult<PatternMetricResultShape>> {
    const now = this.now();
    const intervalSeconds =
      runContext?.check.intervalSeconds ?? MIN_WINDOW_SECONDS;
    const { from, readTo } = computeWindowBounds({
      now,
      windowSeconds: config.windowSeconds,
      intervalSeconds,
    });

    const { reader } = client;
    // Include the in-progress minute (`readTo`), like the sibling collectors,
    // so a fresh burst counts immediately. Any REJECTION propagates as a
    // transport failure (the DB could not answer); an empty window is a metric.
    const [window, detail] = await Promise.all([
      reader.readPatternVariableWindow({
        patternId: config.patternId,
        varIndex: config.variableIndex,
        from,
        to: readTo,
      }),
      reader.readPatternDetail({ patternId: config.patternId }),
    ]);

    const result: PatternMetricResult = buildPatternMetric({ window });
    const { pattern } = patternEvidence({ detail });
    return { result: { ...result, ...(pattern ? { pattern } : {}) } };
  }

  /**
   * `variable 2 of “Request took <*> ms”`, from the template the run read. An
   * old run whose result lacks `pattern` falls back to the CURRENT config's
   * template ({@link resolveInstanceText}).
   */
  describeInstance({
    config,
    result,
    instanceText,
  }: {
    config: PatternMetricConfig | undefined;
    result: PatternMetricResultShape | undefined;
    instanceText?: string;
  }): string | undefined {
    const quoted = quoteInstanceValue({
      value: result?.pattern ?? instanceText,
      max: 64,
    });
    if (!quoted) return undefined;
    return config ? `variable ${config.variableIndex + 1} of ${quoted}` : `${quoted} pattern`;
  }

  /**
   * The CURRENT config's pattern template per instance, resolved in ONE batch
   * (see {@link ResolvePatternTemplates}), so an old run reads by its real
   * pattern instead of "Pattern metric #2".
   */
  async resolveInstanceText({
    configs,
  }: {
    configs: ReadonlyArray<PatternMetricConfig | undefined>;
  }): Promise<ReadonlyArray<string | undefined>> {
    const ids = configs.flatMap((config) => (config?.patternId ? [config.patternId] : []));
    const templates = this.resolvePatternTemplates
      ? await this.resolvePatternTemplates(ids)
      : new Map<string, string>();
    return configs.map((config) =>
      config ? templates.get(config.patternId) : undefined,
    );
  }

  mergeResult(
    { existing, run: newRun }: { existing: PatternMetricAggregatedResult | undefined; run: HealthCheckRunForAggregation<PatternMetricResultShape> },
  ): PatternMetricAggregatedResult {
    const m = newRun.metadata;
    return {
      avgValue: mergeAverage({ existing: existing?.avgValue, value: m?.avgValue }),
      minValue: mergeMinMax({ existing: existing?.minValue, value: m?.minValue }),
      maxValue: mergeMinMax({ existing: existing?.maxValue, value: m?.maxValue }),
      avgSampleCount: mergeAverage({ existing: existing?.avgSampleCount, value: m?.sampleCount }),
    };
  }
}
