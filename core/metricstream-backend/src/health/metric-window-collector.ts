import { z } from "zod";
import { defineCollectorResult } from "@checkstack/common";
/**
 * `metric-window` collector: the way to assert on a metric stream. It resolves
 * the series matching a `(metricName, labelFilters)` selection, reads their
 * pre-aggregated minute buckets over a complete-minute window, and exposes the
 * folded values as numeric, assertable, chart-annotated metrics.
 *
 * Collector rule: a read FAILURE (our own DB unreachable) throws and is mapped
 * by the executor to a transport failure. A zero count, a stale metric, or a
 * huge value are METRICS - assertions decide health, never the collector.
 *
 * Anomaly detection is DISABLED on every value field: a metric stream carries
 * arbitrary user domains (bytes, ms, request counts, temperatures, ...), so no
 * single good-direction can be assumed. Users assert against thresholds they
 * know for their metric; the platform anomaly engine is not given a direction
 * it cannot infer. The one exception is `ratio`: ratios are overwhelmingly
 * error rates and saturation, where lower is better.
 *
 * RATIO MODE: setting `denominatorMetricName` adds a second selection over the
 * SAME window. The plain fields keep describing the numerator; `ratio` divides
 * one aggregate of each side (see `computeRatio`).
 */

import { field } from "@checkstack/common";
import {
  Versioned,
  configString,
  configNumber,
  withConfigMeta,
} from "@checkstack/backend-api";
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
  healthResultBoolean,
  healthResultString,
  healthResultSchema,
  computeWindowBounds,
  MIN_WINDOW_SECONDS,
} from "@checkstack/healthcheck-common";
import {
  MAX_LABEL_FILTERS,
  MAX_LABEL_CHARS,
  MAX_METRIC_NAME_CHARS,
  METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER,
  RATIO_OPERAND_FIELDS,
  RATIO_OPERAND_FIELD_LABELS,
  METRICSTREAM_LABEL_KEY_OPTIONS_RESOLVER,
  METRICSTREAM_LABEL_VALUE_OPTIONS_RESOLVER,
  METRICSTREAM_DENOMINATOR_LABEL_KEY_OPTIONS_RESOLVER,
  METRICSTREAM_DENOMINATOR_LABEL_VALUE_OPTIONS_RESOLVER,
  collectRatioConfigIssues,
  collectRatioTypeIssues,
  isRatioEnabled,
  type LabelFilter,
  type MetricType,
  type MetricWindowCollectorConfig,
  type MetricWindowResult,
} from "@checkstack/metricstream-common";
import type { CollectorConfigIssue } from "@checkstack/healthcheck-backend-api";
import {
  metricstreamTransportPlugin,
  type MetricStreamHealthClient,
} from "./strategy";
import type { MetricStreamHealthReader } from "./reader";
import {
  buildMetricWindowResult,
  computeGroupedRatio,
  computeRatio,
  type GroupedRatioSide,
  type MetricWindowGroupFields,
} from "./window";
import { combineWindowAggregates } from "../storage/buckets";
import { METRIC_WINDOW_COLLECTOR_ID } from "./constants";

// ============================================================================
// CONFIG (annotated equivalent of MetricWindowCollectorConfigSchema)
// ============================================================================

/**
 * A single exact-match label filter row. The item's `key` field offers the
 * DISTINCT label keys of the chosen `metricName`; its `value` field offers the
 * DISTINCT values for that `(metricName, key)` pair - the value resolver reads
 * BOTH `metricName` (top-level) and its own row's `key` via the DynamicForm
 * row-scoped-formValues capability (UI investigation outcome (b)).
 */
const labelFilterConfigSchema = z.object({
  key: configString({
    "x-options-resolver": METRICSTREAM_LABEL_KEY_OPTIONS_RESOLVER.id,
    "x-depends-on": ["metricName"],
  })
    .min(1)
    .max(MAX_LABEL_CHARS)
    .describe("Label key to match exactly."),
  value: configString({
    "x-options-resolver": METRICSTREAM_LABEL_VALUE_OPTIONS_RESOLVER.id,
    "x-depends-on": ["metricName", "key"],
  })
    .max(MAX_LABEL_CHARS)
    .describe("Label value the key must equal."),
});

/**
 * A denominator label filter row. Same shape as the numerator's, but its pickers
 * read `denominatorMetricName` instead of `metricName`.
 */
const denominatorLabelFilterConfigSchema = z.object({
  key: configString({
    "x-options-resolver": METRICSTREAM_DENOMINATOR_LABEL_KEY_OPTIONS_RESOLVER.id,
    "x-depends-on": ["denominatorMetricName"],
  })
    .min(1)
    .max(MAX_LABEL_CHARS)
    .describe("Label key to match exactly."),
  value: configString({
    "x-options-resolver": METRICSTREAM_DENOMINATOR_LABEL_VALUE_OPTIONS_RESOLVER.id,
    "x-depends-on": ["denominatorMetricName", "key"],
  })
    .max(MAX_LABEL_CHARS)
    .describe("Label value the key must equal."),
});

/** Ratio sub-fields stay hidden in the editor until a denominator is chosen. */
const HIDDEN_WITHOUT_DENOMINATOR = { denominatorMetricName: [""] };

const operandDescription =
  "increase / ratePerSecond for counters (reset-aware, summed over every " +
  "matching series); lastValue / avgValue / maxValue / minValue for gauges.";

const metricWindowConfigSchema = z.object({
  metricName: configString({
    "x-options-resolver": METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER.id,
    "x-searchable": true,
  })
    .min(1)
    .max(MAX_METRIC_NAME_CHARS)
    .describe(
      "The metric to evaluate. Select the metric stream under General first - " +
        "this searchable list offers the metric names seen on that stream.",
    ),
  labelFilters: z
    .array(labelFilterConfigSchema)
    .max(MAX_LABEL_FILTERS)
    .default([])
    .describe(
      "Exact-match label filters. A series matches when it carries EVERY " +
        "key=value pair; extra labels on the series are ignored. Leave empty to " +
        "aggregate across all series of the metric.",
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
  denominatorMetricName: configString({
    "x-options-resolver": METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER.id,
    "x-searchable": true,
  })
    .max(MAX_METRIC_NAME_CHARS)
    .optional()
    .describe(
      "Optional. Set it to turn this into a RATIO check: `ratio` = numerator " +
        "field / denominator field over the same window (e.g. 5xx requests / " +
        "all requests). May be the same metric as above with different label " +
        "filters. Leave empty for a plain value check.",
    ),
  denominatorLabelFilters: withConfigMeta(
    {
      schema: z.array(denominatorLabelFilterConfigSchema).max(MAX_LABEL_FILTERS),
      meta: { "x-hidden-when": HIDDEN_WITHOUT_DENOMINATOR },
    },
  )
    .default([])
    .describe(
      "Exact-match label filters for the denominator selection. Leave empty to " +
        "divide by all series of the denominator metric.",
    ),
  numeratorField: field
    .enum(RATIO_OPERAND_FIELDS, {
      label: "Numerator aggregate",
      description: `Which aggregate of the numerator selection to divide. Required for a ratio. ${operandDescription}`,
      labels: RATIO_OPERAND_FIELD_LABELS,
      hiddenWhen: HIDDEN_WITHOUT_DENOMINATOR,
    })
    .optional(),
  denominatorField: field
    .enum(RATIO_OPERAND_FIELDS, {
      label: "Denominator aggregate",
      description: `Which aggregate of the denominator selection to divide by. Required for a ratio. ${operandDescription}`,
      labels: RATIO_OPERAND_FIELD_LABELS,
      hiddenWhen: HIDDEN_WITHOUT_DENOMINATOR,
    })
    .optional(),
  minDenominator: configNumber({ "x-hidden-when": HIDDEN_WITHOUT_DENOMINATOR })
    .min(0)
    .max(1_000_000_000_000)
    .optional()
    .describe(
      "Skip the ratio while the denominator is below this value (e.g. 20 " +
        "requests), so 1 error out of 1 request at night is not a 100% error " +
        "rate. A skipped ratio reports ratio 0 and ratioEvaluated false.",
    ),
  groupBy: configString({
    "x-options-resolver": METRICSTREAM_DENOMINATOR_LABEL_KEY_OPTIONS_RESOLVER.id,
    "x-depends-on": ["denominatorMetricName"],
    "x-hidden-when": HIDDEN_WITHOUT_DENOMINATOR,
  })
    .max(MAX_LABEL_CHARS)
    .optional()
    .describe(
      "Optional label key (e.g. `procedure`): also compute the ratio per value " +
        "of this label and report the worst one in `worstGroup` / " +
        "`worstGroupRatio`, so one check covers \"any procedure above 5% " +
        "errors\". `minDenominator` applies per group. Series without the " +
        "label are left out of the groups.",
    ),
}).superRefine((config, ctx) => {
  for (const issue of collectRatioConfigIssues(config)) {
    ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
  }
});

/** The parsed collector config matches the FROZEN common shape by construction. */
type MetricWindowConfig = MetricWindowCollectorConfig;

// ============================================================================
// RESULT
// ============================================================================

const metricWindowResultSchema = healthResultSchema({
  lastValue: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Last value",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }).describe(
    "The latest sample across matching series (by sample time) over the window. " +
      "0 when the selection had no samples - guard with `sampleCount > 0`.",
  ),
  avgValue: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Average value",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }).describe(
    "Sample-weighted mean across matching series over the window. Unit is " +
      "domain-specific (whatever the metric measures). 0 when there were no samples.",
  ),
  minValue: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Minimum value",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }).describe("Smallest sample across matching series over the window. 0 when none."),
  maxValue: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Maximum value",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }).describe("Largest sample across matching series over the window. 0 when none."),
  sampleCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Sample count",
    "x-chart-priority": 60,
    "x-anomaly-enabled": false,
  }).describe(
    "How many samples the window covered across matching series. 0 means the " +
      "selection matched no data - the value fields then report 0, so guard value " +
      "assertions with `sampleCount > 0`.",
  ),
  seriesCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Series count",
    "x-chart-priority": 70,
    "x-anomaly-enabled": false,
  }).describe(
    "Distinct matching series that had data in the window (label cardinality of the selection).",
  ),
  ratePerSecond: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Rate",
    "x-chart-unit": "/s",
    "x-chart-priority": 15,
    "x-anomaly-enabled": false,
  }).describe(
    "Per-second increase of a COUNTER over the window (reset-aware; delta and " +
      "cumulative counters both supported). 0 for gauges - rate/increase are " +
      "counters-only.",
  ),
  increase: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Increase",
    "x-chart-priority": 25,
    "x-anomaly-enabled": false,
  }).describe(
    "Total increase of a COUNTER over the window (reset-aware). 0 for gauges.",
  ),
  secondsSinceLastSample: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Seconds since last sample",
    "x-chart-unit": "s",
    "x-chart-priority": 50,
    // Absence is asserted directly (e.g. `secondsSinceLastSample < 600`), not
    // learned as an anomaly - the value grows unboundedly during staleness.
    "x-anomaly-enabled": false,
  }).describe(
    "Whole seconds since the selection last received a sample; counts from stream " +
      "creation when the selection has never been seen (not a sentinel), so an " +
      "absence assertion like `secondsSinceLastSample < 600` is meaningful from creation.",
  ),
  ratio: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Ratio",
    "x-chart-priority": 5,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": true,
    "x-anomaly-direction": "lower-is-better",
    "x-anomaly-min-absolute-delta": 0.01,
  })
    .optional()
    .describe(
      "Ratio checks only (`denominatorMetricName` set): numerator field / " +
        "denominator field over the window, e.g. 0.02 = 2%. Reports 0 when the " +
        "ratio was skipped (see `ratioEvaluated`), so `ratio < 0.05` PASSES at " +
        "low traffic by design. For a `greaterThan` assertion (e.g. free memory " +
        "/ total > 0.1), also assert `ratioEvaluated isTrue` so missing data fails.",
    ),
  ratioEvaluated: healthResultBoolean({
    "x-chart-type": "boolean",
    "x-chart-label": "Ratio evaluated",
    "x-chart-priority": 6,
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe(
      "Ratio checks only: false when the ratio was skipped because the " +
        "denominator had no samples, was 0, or was below `minDenominator`.",
    ),
  denominatorValue: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Denominator",
    "x-chart-priority": 7,
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe(
      "Ratio checks only: the denominator aggregate the ratio divided by (0 when the denominator had no samples).",
    ),
  worstGroup: healthResultString({
    "x-chart-type": "text",
    "x-chart-label": "Worst group",
    "x-chart-priority": 8,
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe(
      "`groupBy` ratio checks only: the value of the `groupBy` label with the " +
        "highest evaluated ratio, or \"\" when no group was evaluated.",
    ),
  worstGroupRatio: healthResultNumber({
    "x-chart-type": "line",
    "x-chart-label": "Worst group ratio",
    "x-chart-priority": 9,
    "x-chart-good-direction": "down",
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe(
      "`groupBy` ratio checks only: the worst group's ratio (0 when no group " +
        "was evaluated). Assert `worstGroupRatio < 0.05` for \"no group above " +
        "5%\"; pair with `groupsEvaluated > 0` if missing groups must fail.",
    ),
  groupsEvaluated: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Groups evaluated",
    "x-chart-priority": 66,
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe(
      "`groupBy` ratio checks only: groups whose denominator passed " +
        "`minDenominator`. 0 also when no series carries the `groupBy` label.",
    ),
  denominatorSampleCount: healthResultNumber({
    "x-chart-type": "counter",
    "x-chart-label": "Denominator samples",
    "x-chart-priority": 65,
    "x-anomaly-enabled": false,
  })
    .optional()
    .describe(
      "Ratio checks only: samples the denominator selection covered over the window.",
    ),
});

export type MetricWindowResultShape = z.infer<typeof metricWindowResultSchema>;

// ============================================================================
// AGGREGATION
// ============================================================================

// Each run reads an independent window sample, so bucket aggregation AVERAGES
// the samples (never sums - a raw sum would scale with how many evaluation runs
// land in the bucket). Extrema fold as a min/max range.
const metricWindowAggregatedFields = {
  avgLastValue: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg last value",
    "x-chart-priority": 10,
    "x-anomaly-enabled": false,
  }),
  avgValue: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg value",
    "x-chart-priority": 20,
    "x-anomaly-enabled": false,
  }),
  minValue: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Value range (min)",
    "x-chart-priority": 40,
    "x-anomaly-enabled": false,
  }),
  maxValue: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Value range (max)",
    "x-chart-priority": 30,
    "x-anomaly-enabled": false,
  }),
  avgRatePerSecond: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg rate",
    "x-chart-unit": "/s",
    "x-chart-priority": 15,
    "x-anomaly-enabled": false,
  }),
  avgSampleCount: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg sample count",
    "x-chart-priority": 60,
    "x-anomaly-enabled": false,
  }),
  secondsSinceLastSample: aggregatedMinMax({
    "x-chart-type": "line",
    "x-chart-label": "Seconds since last sample",
    "x-chart-unit": "s",
    "x-chart-priority": 50,
    "x-anomaly-enabled": false,
  }),
  // Only evaluated ratios are averaged: a skipped ratio's 0 is a placeholder,
  // not a reading.
  avgRatio: aggregatedAverage({
    "x-chart-type": "line",
    "x-chart-label": "Avg ratio",
    "x-chart-priority": 5,
    "x-anomaly-enabled": false,
  }),
};

export type MetricWindowAggregatedResult = InferAggregatedResult<
  typeof metricWindowAggregatedFields
>;

// ============================================================================
// COLLECTOR
// ============================================================================

/**
 * Look up a metric's type in a stream's name registry; `null` when the stream
 * has not seen the metric yet. Used by semantic config validation.
 */
export type LookupMetricType = (args: {
  streamId: string;
  metricName: string;
}) => Promise<MetricType | null>;

/** Evaluate ONE `(metricName, labelFilters)` selection over a window. */
async function evaluateSelection({
  reader,
  metricName,
  labelFilters,
  from,
  readTo,
  windowMinutes,
  now,
}: {
  reader: MetricStreamHealthReader;
  metricName: string;
  labelFilters: LabelFilter[];
  from: Date;
  readTo: Date;
  windowMinutes: number;
  now: Date;
}): Promise<{ result: MetricWindowResult; metricType: MetricType | null }> {
  // Any REJECTION below propagates as a transport failure (the DB could not
  // answer); an empty selection / zero samples is a metric, never an error.
  const selection = await reader.resolveSelection({ metricName, labelFilters });

  if (selection.seriesIds.length === 0) {
    // Never-seen selection: zeroed values, staleness counted from stream age.
    const result = buildMetricWindowResult({
      aggregate: {
        sampleCount: 0,
        sum: 0,
        min: null,
        max: null,
        last: null,
        lastTs: null,
        deltaSum: 0,
        seriesCount: 0,
      },
      metricType: selection.metricType,
      counterKind: selection.counterKind,
      cumulativePoints: [],
      windowMinutes,
      now,
      lastSampleAt: null,
      streamCreatedAt: reader.streamCreatedAt,
    });
    return { result, metricType: selection.metricType };
  }

  const needsCumulative =
    selection.metricType === "counter" && selection.counterKind !== "delta";

  const [aggregate, cumulativePoints] = await Promise.all([
    reader.readWindowAggregate({
      seriesIds: selection.seriesIds,
      from,
      to: readTo,
    }),
    needsCumulative
      ? reader.readCumulativePoints({
          seriesIds: selection.seriesIds,
          from,
          to: readTo,
        })
      : Promise.resolve([]),
  ]);

  const result = buildMetricWindowResult({
    aggregate,
    metricType: selection.metricType,
    counterKind: selection.counterKind,
    cumulativePoints,
    windowMinutes,
    now,
    lastSampleAt: selection.lastSampleAt,
    streamCreatedAt: reader.streamCreatedAt,
  });
  return { result, metricType: selection.metricType };
}

/**
 * Evaluate ONE selection for a `groupBy` ratio: read every series' aggregate
 * and cumulative points ONCE (plus labels), then derive both the overall
 * result (the per-series aggregates folded together) and the grouped side.
 * Costs one grouped query per tier instead of one query per group.
 */
async function evaluateGroupedSelection({
  reader,
  metricName,
  labelFilters,
  from,
  readTo,
  windowMinutes,
  now,
}: {
  reader: MetricStreamHealthReader;
  metricName: string;
  labelFilters: LabelFilter[];
  from: Date;
  readTo: Date;
  windowMinutes: number;
  now: Date;
}): Promise<{
  result: MetricWindowResult;
  metricType: MetricType | null;
  side: GroupedRatioSide;
}> {
  const selection = await reader.resolveSelection({
    metricName,
    labelFilters,
    withLabels: true,
  });
  const needsCumulative =
    selection.metricType === "counter" && selection.counterKind !== "delta";
  const [perSeries, cumulativePoints] =
    selection.seriesIds.length === 0
      ? [new Map(), []]
      : await Promise.all([
          reader.readPerSeriesWindowAggregates({
            seriesIds: selection.seriesIds,
            from,
            to: readTo,
          }),
          needsCumulative
            ? reader.readCumulativePoints({
                seriesIds: selection.seriesIds,
                from,
                to: readTo,
              })
            : Promise.resolve([]),
        ]);
  const result = buildMetricWindowResult({
    // Folding every series' aggregate equals the selection-wide aggregate;
    // the map size is the exact distinct count of series with data.
    aggregate: combineWindowAggregates({
      parts: [...perSeries.values()],
      seriesCount: perSeries.size,
    }),
    metricType: selection.metricType,
    counterKind: selection.counterKind,
    cumulativePoints,
    windowMinutes,
    now,
    lastSampleAt: selection.lastSampleAt,
    streamCreatedAt: reader.streamCreatedAt,
  });
  return {
    result,
    metricType: selection.metricType,
    side: {
      metricType: selection.metricType,
      counterKind: selection.counterKind,
      seriesIds: selection.seriesIds,
      seriesLabels: selection.seriesLabels ?? [],
      perSeries,
      cumulativePoints,
    },
  };
}

/** Read `streamId` from a raw strategy config record. */
function readStreamId(
  strategyConfig: Record<string, unknown>,
): string | undefined {
  const value = strategyConfig.streamId;
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** What this result means to a user: assertable fields, default rules. */
export const metricWindowResultContract = defineCollectorResult({
  schema: metricWindowResultSchema,
  assertable: {
    lastValue: { label: "Last value", symptom: "had an unexpected value", kind: "number" },
    avgValue: { label: "Average value", symptom: "had an unexpected average value", kind: "number" },
    minValue: { label: "Minimum value", symptom: "had an unexpected minimum value", kind: "number" },
    maxValue: { label: "Maximum value", symptom: "had an unexpected maximum value", kind: "number" },
    sampleCount: { label: "Sample count", symptom: "had an unexpected number of samples", kind: "number" },
    seriesCount: { label: "Series count", symptom: "matched an unexpected number of series", kind: "number" },
    ratePerSecond: { label: "Rate", symptom: "had an unexpected rate", kind: "number", unit: "/s" },
    increase: { label: "Increase", symptom: "had an unexpected increase", kind: "number" },
    secondsSinceLastSample: { label: "Time since last sample", symptom: "stopped receiving samples", kind: "duration", unit: "s" },
    ratio: { label: "Ratio", symptom: "had an unexpected ratio", kind: "number" },
    ratioEvaluated: { label: "Ratio evaluated", symptom: "could not compute its ratio", kind: "boolean" },
    denominatorValue: { label: "Denominator", symptom: "had an unexpected denominator", kind: "number" },
    worstGroup: { label: "Worst group", symptom: "had an unexpected worst group", kind: "string" },
    worstGroupRatio: { label: "Worst group ratio", symptom: "had a group with an unexpected ratio", kind: "number" },
    groupsEvaluated: { label: "Groups evaluated", symptom: "evaluated an unexpected number of groups", kind: "number" },
    denominatorSampleCount: { label: "Denominator samples", symptom: "had too few denominator samples", kind: "number" },
  },
});

export class MetricWindowCollector
  implements
    CollectorStrategy<
      MetricStreamHealthClient,
      MetricWindowConfig,
      MetricWindowResultShape,
      typeof metricWindowAggregatedFields
    >
{
  id = METRIC_WINDOW_COLLECTOR_ID;
  label = "Metric window";
  instanceNoun = { singular: "metric", plural: "metrics" };
  description =
    "Windowed metric values for a stream selection, aggregated. " +
    "Optionally divides by a second (denominator) selection for error rates, " +
    "saturation and mean latency from histogram _sum/_count";

  supportedPlugins = [metricstreamTransportPlugin];
  allowMultiple = true;

  /** This instance's name in a run (see `CollectorStrategy.describeInstance`). */
  describeInstance({
    config,
  }: {
    config: MetricWindowConfig | undefined;
    result: MetricWindowResultShape | undefined;
  }): string | undefined {
    if (!config?.metricName) return undefined;
    const filters = (config.labelFilters ?? [])
      .map((filter) => `${filter.key}="${filter.value}"`)
      .join(", ");
    const metric = filters ? `${config.metricName}{${filters}}` : config.metricName;
    return config.denominatorMetricName ? `${metric} / ${config.denominatorMetricName}` : metric;
  }

  config = new Versioned({ version: 1, schema: metricWindowConfigSchema });
  result = new Versioned({ version: 1, schema: metricWindowResultSchema });
  resultContract = metricWindowResultContract;
  aggregatedResult = new VersionedAggregated({
    version: 1,
    fields: metricWindowAggregatedFields,
  });

  private readonly now: () => Date;
  private readonly lookupMetricType: LookupMetricType | undefined;

  /**
   * @param now - injectable clock so the complete-minute window is
   *   deterministic in tests.
   * @param lookupMetricType - name-registry lookup for semantic validation;
   *   without it `validateConfig` only applies the structural rules.
   */
  constructor({
    now = () => new Date(),
    lookupMetricType,
  }: {
    now?: () => Date;
    lookupMetricType?: LookupMetricType;
  } = {}) {
    this.now = now;
    this.lookupMetricType = lookupMetricType;
  }

  async validateConfig({
    config,
    strategyConfig,
  }: {
    config: MetricWindowConfig;
    strategyConfig: Record<string, unknown>;
  }): Promise<CollectorConfigIssue[]> {
    const streamId = readStreamId(strategyConfig);
    const lookup = this.lookupMetricType;
    const ratio = isRatioEnabled(config);
    // Without a stream or a lookup we can still flag leftover ratio fields.
    const [numeratorType, denominatorType] =
      streamId && lookup && ratio
        ? await Promise.all([
            lookup({ streamId, metricName: config.metricName }),
            lookup({
              streamId,
              metricName: config.denominatorMetricName ?? "",
            }),
          ])
        : [null, null];
    return collectRatioTypeIssues({ config, numeratorType, denominatorType });
  }

  async execute({
    config,
    client,
    runContext,
  }: {
    config: MetricWindowConfig;
    client: MetricStreamHealthClient;
    pluginId: string;
    runContext?: CollectorRunContext;
  }): Promise<CollectorResult<MetricWindowResultShape>> {
    const now = this.now();
    const intervalSeconds =
      runContext?.check.intervalSeconds ?? MIN_WINDOW_SECONDS;
    const { from, readTo, windowMinutes } = computeWindowBounds({
      now,
      windowSeconds: config.windowSeconds,
      intervalSeconds,
    });
    const { reader } = client;
    const window = { reader, from, readTo, windowMinutes, now };

    const denominatorMetricName = config.denominatorMetricName?.trim();
    if (!denominatorMetricName) {
      const { result } = await evaluateSelection({
        ...window,
        metricName: config.metricName,
        labelFilters: config.labelFilters,
      });
      return { result };
    }

    // The schema refine guarantees both fields when a denominator is set.
    const numeratorField = config.numeratorField ?? "increase";
    const denominatorField = config.denominatorField ?? "increase";
    const groupBy = config.groupBy?.trim();

    // Ratio: both selections over the IDENTICAL window. With `groupBy`, each
    // side is read per series once and regrouped in memory.
    let numerator: { result: MetricWindowResult; metricType: MetricType | null };
    let denominator: { result: MetricWindowResult; metricType: MetricType | null };
    let groupFields: Partial<MetricWindowGroupFields> = {};
    if (groupBy) {
      const [groupedNumerator, groupedDenominator] = await Promise.all([
        evaluateGroupedSelection({
          ...window,
          metricName: config.metricName,
          labelFilters: config.labelFilters,
        }),
        evaluateGroupedSelection({
          ...window,
          metricName: denominatorMetricName,
          labelFilters: config.denominatorLabelFilters,
        }),
      ]);
      numerator = groupedNumerator;
      denominator = groupedDenominator;
      groupFields = computeGroupedRatio({
        numerator: groupedNumerator.side,
        denominator: groupedDenominator.side,
        groupBy,
        numeratorField,
        denominatorField,
        minDenominator: config.minDenominator,
        windowMinutes,
        now,
        streamCreatedAt: reader.streamCreatedAt,
      });
    } else {
      [numerator, denominator] = await Promise.all([
        evaluateSelection({
          ...window,
          metricName: config.metricName,
          labelFilters: config.labelFilters,
        }),
        evaluateSelection({
          ...window,
          metricName: denominatorMetricName,
          labelFilters: config.denominatorLabelFilters,
        }),
      ]);
    }
    const ratioFields = computeRatio({
      numerator: numerator.result,
      denominator: denominator.result,
      numeratorField,
      denominatorField,
      minDenominator: config.minDenominator,
    });
    const result = { ...numerator.result, ...ratioFields, ...groupFields };

    // A counter-only operand on a metric that turned out to be a gauge can
    // never produce a ratio: that is a CONFIG error that stops the probe from
    // meaning anything, not an application result, so it is surfaced as one.
    const typeIssues = collectRatioTypeIssues({
      config,
      numeratorType: numerator.metricType,
      denominatorType: denominator.metricType,
    });
    if (typeIssues.length > 0) {
      return {
        result,
        error: typeIssues.map((issue) => issue.message).join(" "),
      };
    }
    return { result };
  }

  mergeResult(
    { existing, run: newRun }: { existing: MetricWindowAggregatedResult | undefined; run: HealthCheckRunForAggregation<MetricWindowResultShape> },
  ): MetricWindowAggregatedResult {
    const m = newRun.metadata;
    return {
      avgLastValue: mergeAverage({ existing: existing?.avgLastValue, value: m?.lastValue }),
      avgValue: mergeAverage({ existing: existing?.avgValue, value: m?.avgValue }),
      minValue: mergeMinMax({ existing: existing?.minValue, value: m?.minValue }),
      maxValue: mergeMinMax({ existing: existing?.maxValue, value: m?.maxValue }),
      avgRatePerSecond: mergeAverage(
        { existing: existing?.avgRatePerSecond, value: m?.ratePerSecond },
      ),
      avgSampleCount: mergeAverage({ existing: existing?.avgSampleCount, value: m?.sampleCount }),
      secondsSinceLastSample: mergeMinMax(
        { existing: existing?.secondsSinceLastSample, value: m?.secondsSinceLastSample },
      ),
      avgRatio: mergeAverage(
        { existing: existing?.avgRatio, value: m?.ratioEvaluated ? m.ratio : undefined },
      ),
    };
  }
}
