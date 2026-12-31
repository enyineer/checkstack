import { z } from "zod";
import {
  MAX_EXEMPLARS_PER_POINT,
  MetricExemplarSchema,
} from "@checkstack/telemetry-common";
import {
  field,
  MAX_RESOURCE_ID_CHARS,
  ResourceIdSchema,
  partialUpdate,
} from "@checkstack/common";
import { MetricStreamIdSchema } from "./ids";

// =============================================================================
// LIMITS
// =============================================================================

/** Max entries a single metric-window collector `labelFilters` array may hold. */
export const MAX_LABEL_FILTERS = 20;

/** Upper bound (characters) on a metric name carried in a request. */
export const MAX_METRIC_NAME_CHARS = 1024;

/** Upper bound (characters) on a single label key or value. */
export const MAX_LABEL_CHARS = 1024;

// =============================================================================
// METRIC TYPE + COUNTER KIND
// =============================================================================

/**
 * A datapoint's metric type. Histograms/summaries are DECOMPOSED at the source
 * parser into `<name>_sum` + `<name>_count` counters, so exactly two shapes
 * flow through storage.
 */
export const METRIC_TYPES = ["gauge", "counter"] as const;
export const MetricTypeSchema = z.enum(METRIC_TYPES);
export type MetricType = z.infer<typeof MetricTypeSchema>;

/**
 * How a counter's samples are reported. `cumulative` (Prometheus + OTLP
 * cumulative) reports an ever-growing total; rate/increase are derived at read
 * time by differencing successive `last` values with reset detection. `delta`
 * (OTLP delta temporality) reports per-interval increments that are summed into
 * the minute bucket's `deltaSum`. A series' flavor is tagged ONCE by the parser
 * (the `metric_series.counterKind` column) and never mixed. Meaningless for
 * gauges.
 */
export const COUNTER_KINDS = ["cumulative", "delta"] as const;
export const CounterKindSchema = z.enum(COUNTER_KINDS);
export type CounterKind = z.infer<typeof CounterKindSchema>;

// =============================================================================
// STREAM CONFIG (caps + retention)
// =============================================================================

/**
 * Per-stream cardinality, rate and retention policy. Every field has a default
 * so an empty object parses to the full policy; updates send a partial and
 * merge.
 */
export const MetricStreamConfigSchema = z.object({
  /** Max distinct series kept per stream. New series past the cap are DROPPED
   * (counted + surfaced); existing series keep updating.
   *
   * BEST-EFFORT PER-POD-FLUSH: the cap is enforced by each flush re-reading the
   * live series count inside its transaction, so under concurrent flushes on
   * multiple pods the effective ceiling can briefly overshoot by up to
   * (pods x new-series-per-flush) before the counts reconcile. There is NO
   * cross-pod advisory lock on admission - that is a deliberate trade to keep
   * the hot ingest path lock-free. The overshoot is bounded and self-correcting
   * (subsequent flushes see the higher count and admit fewer), and retention
   * later reclaims series that stop reporting. */
  seriesCap: field
    .number({
      label: "Series to keep",
      description:
        "A series is one metric with one set of labels. New series above the limit are not stored; the others keep their values.",
      unit: "series",
      integer: true,
      min: 100,
      max: 1_000_000,
      section: "caps",
    })
    .default(5000),
  /** Hours to keep minute-grain buckets before rolling them up to hourly. */
  minuteRetentionHours: field
    .duration({
      label: "Keep values per minute for",
      description: "How long the values are kept per minute. After that they are kept per hour.",
      storedAs: "h",
      presets: ["24h", "48h", "7d"],
      min: "1h",
      max: "30d",
      section: "retention",
    })
    .int()
    .default(48),
  /** Days to keep hourly buckets and important events. */
  hourlyRetentionDays: field
    .duration({
      label: "Keep values per hour for",
      description: "How long the values per hour and the important events are kept.",
      storedAs: "d",
      presets: ["30d", "90d", "365d"],
      min: "1d",
      max: "730d",
      section: "retention",
    })
    .int()
    .default(90),
  /** Soft ingest rate limit per stream per minute (429 + Retry-After above it). */
  softDatapointsPerMinute: field
    .number({
      label: "Values to accept per minute",
      description:
        "Senders are asked to try again later when more values arrive. 0 turns the limit off.",
      unit: "values/min",
      integer: true,
      min: 0,
      max: 100_000_000,
      section: "caps",
      advanced: true,
    })
    .default(60_000),
  /** Hard cap on datapoints accepted in a single ingest request (400/partial). */
  maxDatapointsPerRequest: field
    .number({
      label: "Values to accept per request",
      description: "A request with more values is cut off after this many.",
      unit: "values",
      integer: true,
      min: 1,
      max: 1_000_000,
      section: "caps",
      advanced: true,
    })
    .default(10_000),
});
export type MetricStreamConfig = z.infer<typeof MetricStreamConfigSchema>;

/** Partial config for updates: any subset of {@link MetricStreamConfigSchema}. */
export const MetricStreamConfigInputSchema = partialUpdate(MetricStreamConfigSchema);

/** Compile-time defaults, for callers that need the policy without parsing. */
export const DEFAULT_METRIC_STREAM_CONFIG: MetricStreamConfig =
  MetricStreamConfigSchema.parse({});

// =============================================================================
// STREAM
// =============================================================================

export const MetricStreamSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** Catalog environment the stream belongs to; `null` = every environment. */
  environmentId: ResourceIdSchema.nullable(),
  config: MetricStreamConfigSchema,
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type MetricStream = z.infer<typeof MetricStreamSchema>;

export const CreateMetricStreamSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(2000).optional(),
  environmentId: ResourceIdSchema
    .optional()
    .describe(
      "Id of the catalog environment of the stream. It MUST be an environment that exists in the catalog (find ids with the catalog's list environments tool); an unknown id is rejected. Omit for a stream shown in all environments.",
    ),
  config: MetricStreamConfigInputSchema.optional(),
});
export type CreateMetricStream = z.infer<typeof CreateMetricStreamSchema>;

export const UpdateMetricStreamSchema = z.object({
  name: z.string().min(1).max(255).optional(),
  description: z.string().max(2000).nullable().optional(),
  environmentId: ResourceIdSchema
    .nullable()
    .optional()
    .describe(
      "Id of the catalog environment of the stream. It MUST be an environment that exists in the catalog (find ids with the catalog's list environments tool); an unknown id is rejected. null clears it (the stream is then shown in all environments). Omit to keep the current value.",
    ),
  config: MetricStreamConfigInputSchema.optional(),
});
export type UpdateMetricStream = z.infer<typeof UpdateMetricStreamSchema>;

// =============================================================================
// SOURCE TOKENS
// =============================================================================
//
// Push-token CRUD moved to the telemetry platform: a shipper authenticates with
// a per-instance bearer token the PLATFORM mints for a `metricstream.push`
// source instance (hash-only storage, shown once, rotatable). The plugin no
// longer owns a token table, mint/revoke RPCs, or their DTOs. The `ckms_` FORMAT
// helpers (prefix / isMetricstreamToken / extractIngestToken) live in `./token`
// and stay - the endpoints and the satellite forwarder still extract tokens from
// requests before handing them to the platform verifier.

// =============================================================================
// PROMETHEUS SCRAPE (constants + URL schema reused by the telemetry pull source
// type "metricstream.prometheus-scrape"; the scrape CRUD DTOs are GONE - a scrape
// target is now a telemetry_sources instance owned by the telemetry platform)
// =============================================================================

/** Lower bound on a scrape target's poll interval. */
export const MIN_SCRAPE_INTERVAL_SECONDS = 5;
/** Default per-scrape HTTP timeout. */
export const DEFAULT_SCRAPE_TIMEOUT_MS = 10_000;

/** The only URL schemes a scrape target may use (defense-in-depth vs SSRF). */
export const SCRAPE_TARGET_URL_SCHEMES = ["http:", "https:"] as const;

/** True when `url` parses and carries an allowed (http/https) scheme. */
function isHttpScrapeUrl(url: string): boolean {
  try {
    const scheme = new URL(url).protocol;
    return (SCRAPE_TARGET_URL_SCHEMES as readonly string[]).includes(scheme);
  } catch {
    return false;
  }
}

/**
 * A scrape target URL: a valid absolute URL of at most 2048 chars, restricted to
 * the http/https schemes. The scheme allowlist keeps a target from being pointed
 * at `file:`, `gopher:` and other fetch-adjacent schemes; the runtime scrape path
 * additionally resolves the host through the platform SSRF egress guard before
 * every fetch (cloud-metadata / link-local ranges are denied by default).
 */
export const ScrapeTargetUrlSchema = z
  .string()
  .url()
  .max(2048)
  .refine(isHttpScrapeUrl, {
    message: "Scrape target URL must use the http or https scheme.",
  });

// =============================================================================
// NORMALIZED DATAPOINT (shared shape between source parsers and the sink)
// =============================================================================

/**
 * A single datapoint after protocol normalization, before storage. `streamId`
 * is added by the ingest handler from the resolved token; the flush fold derives
 * the series id from `sha256(streamId + " " + name + " " + canonicalLabelString)`.
 *
 * `value` is the gauge sample OR the counter's CUMULATIVE total (for
 * `cumulative` counters) / the interval INCREMENT (for `delta` counters).
 * `ts` is clamped to `[now - maxLag, now + smallSkew]` at ingest.
 */
export const NormalizedDatapointSchema = z.object({
  /** Metric name, normalized (prom name or OTLP name). */
  name: z.string().min(1).max(MAX_METRIC_NAME_CHARS),
  type: MetricTypeSchema,
  /** Only meaningful for counters; how the samples are reported. */
  counterKind: CounterKindSchema.optional(),
  unit: z.string().optional(),
  /** Sorted at hash time; OTLP resource attrs (service.name etc.) folded in. */
  labels: z.record(z.string(), z.string()),
  value: z.number(),
  ts: z.date(),
  /**
   * Trace-context exemplars sampled on this point (OTLP exemplars /
   * OpenMetrics `# {trace_id=...}`), capped - the chart-to-trace bridge.
   * Shares telemetry-common's {@link MetricExemplarSchema} shape.
   */
  exemplars: z
    .array(MetricExemplarSchema)
    .max(MAX_EXEMPLARS_PER_POINT)
    .optional(),
});
export type NormalizedDatapoint = z.infer<typeof NormalizedDatapointSchema>;

// =============================================================================
// METRIC NAMES + SERIES (autocomplete sources)
// =============================================================================

/**
 * One metric name registered for a stream. Drives the metric autocomplete
 * WITHOUT scanning the series table. `seriesCount` is maintained as series are
 * admitted/removed.
 */
export const MetricNameInfoSchema = z.object({
  name: z.string(),
  type: MetricTypeSchema,
  counterKind: CounterKindSchema.nullable(),
  unit: z.string().nullable(),
  help: z.string().nullable(),
  seriesCount: z.number(),
  lastSeenAt: z.date(),
});
export type MetricNameInfo = z.infer<typeof MetricNameInfoSchema>;

/** One concrete series (a metric name + a specific label set). */
export const MetricSeriesInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  labels: z.record(z.string(), z.string()),
  firstSeenAt: z.date(),
  lastSeenAt: z.date(),
});
export type MetricSeriesInfo = z.infer<typeof MetricSeriesInfoSchema>;

/** One exact-match label filter `{ key, value }`. */
export const LabelFilterSchema = z.object({
  key: z.string().min(1).max(MAX_LABEL_CHARS),
  value: z.string().max(MAX_LABEL_CHARS),
});
export type LabelFilter = z.infer<typeof LabelFilterSchema>;

// =============================================================================
// AUTOCOMPLETE QUERIES + RESULTS
// =============================================================================

export const ListMetricNamesSchema = z.object({
  streamId: MetricStreamIdSchema,
  /** Case-insensitive substring filter on the metric name. */
  query: z.string().max(MAX_METRIC_NAME_CHARS).optional(),
  limit: z.number().int().min(1).max(500).default(200),
});
export type ListMetricNames = z.infer<typeof ListMetricNamesSchema>;

export const ListMetricNamesResultSchema = z.object({
  names: z.array(MetricNameInfoSchema),
});

export const ListLabelKeysSchema = z.object({
  streamId: MetricStreamIdSchema,
  metricName: z.string().min(1).max(MAX_METRIC_NAME_CHARS),
  limit: z.number().int().min(1).max(500).default(200),
});
export type ListLabelKeys = z.infer<typeof ListLabelKeysSchema>;

export const ListLabelKeysResultSchema = z.object({
  keys: z.array(z.string()),
});

export const ListLabelValuesSchema = z.object({
  streamId: MetricStreamIdSchema,
  metricName: z.string().min(1).max(MAX_METRIC_NAME_CHARS),
  key: z.string().min(1).max(MAX_LABEL_CHARS),
  /** Case-insensitive substring filter on the label value. */
  query: z.string().max(MAX_LABEL_CHARS).optional(),
  limit: z.number().int().min(1).max(500).default(200),
});
export type ListLabelValues = z.infer<typeof ListLabelValuesSchema>;

export const ListLabelValuesResultSchema = z.object({
  values: z.array(z.string()),
});

/** Compact metric-series summary for the metrics browser (bounded list). */
export const ListMetricSeriesSchema = z.object({
  streamId: MetricStreamIdSchema,
  metricName: z.string().min(1).max(MAX_METRIC_NAME_CHARS),
  limit: z.number().int().min(1).max(200).default(50),
});
export type ListMetricSeries = z.infer<typeof ListMetricSeriesSchema>;

export const ListMetricSeriesResultSchema = z.object({
  series: z.array(MetricSeriesInfoSchema),
});

// =============================================================================
// BUCKETS (windowed aggregates for charts + the collector read path)
// =============================================================================

export const BucketGrainSchema = z.enum(["minute", "hour"]);
export type BucketGrain = z.infer<typeof BucketGrainSchema>;

/**
 * One aggregated bucket over all series matching a `(metricName, labelFilters)`
 * selection, at one tier. `last`/`lastTs` follow latest-lastTs-wins semantics;
 * `deltaSum` is the summed per-interval increments (delta counters). `min`/`max`
 * are null when the bucket has no samples.
 *
 * `increase` is the CUMULATIVE-counter increase in the bucket: for each matching
 * series, its own `last` minus its previous bucket's `last` (reset-aware: a
 * decrease means the counter restarted, so the post-reset value IS the
 * increase; a series' first bucket contributes 0), summed across series. Read
 * rates from this, never from the bucket-wide `last`: that is the newest sample
 * of WHICHEVER series reported last, so differencing it mixes unrelated
 * counters. 0 for gauges and delta counters (use `deltaSum` for those).
 *
 * `increasePerSecond` is the rate of that increase. Per series, it divides by the
 * time since the previous sample when that is longer than the bucket: a counter
 * sampled every 5 minutes puts the increase of 5 minutes into one minute.
 */
export const MetricBucketPointSchema = z.object({
  bucketStart: z.date(),
  count: z.number(),
  sum: z.number(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  last: z.number().nullable(),
  lastTs: z.date().nullable(),
  deltaSum: z.number(),
  increase: z.number(),
  increasePerSecond: z.number().optional(),
});
export type MetricBucketPoint = z.infer<typeof MetricBucketPointSchema>;

export const GetMetricBucketsSchema = z.object({
  streamId: MetricStreamIdSchema,
  metricName: z.string().min(1).max(MAX_METRIC_NAME_CHARS),
  labelFilters: z.array(LabelFilterSchema).max(MAX_LABEL_FILTERS).optional(),
  from: z.coerce.date(),
  to: z.coerce.date(),
  /** Omitted = auto-pick minute vs hour tier from the window width. */
  grain: BucketGrainSchema.optional(),
});
export type GetMetricBuckets = z.infer<typeof GetMetricBucketsSchema>;

/**
 * Max exemplars a bucket read returns for the WHOLE selection. A metric selection
 * can match many series (each keeping up to {@link MAX_EXEMPLARS_PER_POINT}); the
 * chart only needs a handful of recent chart-to-trace jump-offs, so the union is
 * capped to the newest few - bounding both the query cost and on-chart clutter.
 */
export const MAX_CHART_EXEMPLARS = 12;

/**
 * The most series one bucket read covers. A selection that matches more reports
 * it with `seriesLimit`, and every chart of it says so.
 */
export const MAX_SELECTED_SERIES = 20_000;

/** Set to {@link MAX_SELECTED_SERIES} when the selection matches more series. */
const SeriesLimitSchema = z.number().int().positive().optional();

export const GetMetricBucketsResultSchema = z.object({
  grain: BucketGrainSchema,
  /**
   * The metric's unit as registered by its source (UCUM or free text, e.g.
   * "ms", "By", "%"), so a chart can format values. Absent when the metric
   * carries no unit.
   */
  unit: z.string().nullable().optional(),
  points: z.array(MetricBucketPointSchema),
  /**
   * Trace-context exemplars over the window, unioned across the matching series
   * and capped to the newest {@link MAX_CHART_EXEMPLARS}. Drives the chart's
   * click-through-to-trace markers; empty when the selection carries none.
   */
  exemplars: z.array(MetricExemplarSchema).max(MAX_CHART_EXEMPLARS),
  seriesLimit: SeriesLimitSchema,
});
export type GetMetricBucketsResult = z.infer<
  typeof GetMetricBucketsResultSchema
>;

/** How a chart reads the buckets; also what the largest label values are ranked by. */
export const METRIC_AGGREGATIONS = [
  "avg",
  "sum",
  "min",
  "max",
  "last",
  "count",
  "rate",
] as const;
export type MetricAggregation = (typeof METRIC_AGGREGATIONS)[number];

/** Most series a read split by a label returns, the "Other" one included. */
export const MAX_GROUP_BY_VALUES = 10;

export const GetMetricBucketsByLabelSchema = GetMetricBucketsSchema.extend({
  /** The label to split by: one series per value. */
  groupBy: z.string().min(1).max(MAX_LABEL_CHARS),
  /** What is charted. It decides which values are the largest. */
  aggregation: z.enum(METRIC_AGGREGATIONS).default("avg"),
});
export type GetMetricBucketsByLabel = z.infer<typeof GetMetricBucketsByLabelSchema>;

export const GetMetricBucketsByLabelResultSchema = z.object({
  grain: BucketGrainSchema,
  unit: z.string().nullable().optional(),
  /**
   * One entry per label value, by name. All values with data in the window when
   * there are at most {@link MAX_GROUP_BY_VALUES}, else the largest ones.
   */
  groups: z
    .array(
      z.object({
        /** Null for the series that do not carry the label. */
        value: z.string().nullable(),
        points: z.array(MetricBucketPointSchema),
      }),
    )
    .max(MAX_GROUP_BY_VALUES),
  /** All remaining values together, so the series always add up to the metric. */
  other: z
    .object({
      valueCount: z.number().int().positive(),
      points: z.array(MetricBucketPointSchema),
    })
    .nullable(),
  seriesLimit: SeriesLimitSchema,
});
export type GetMetricBucketsByLabelResult = z.infer<
  typeof GetMetricBucketsByLabelResultSchema
>;

// =============================================================================
// IMPORTANT EVENTS (viewer timeline)
// =============================================================================

export const IMPORTANT_EVENT_TYPES = [
  "series_cap",
  "scrape_failing",
  "silence",
  "silence_recovered",
] as const;

export const ImportantEventTypeSchema = z.enum(IMPORTANT_EVENT_TYPES);
export type ImportantEventType = z.infer<typeof ImportantEventTypeSchema>;

export const ImportantEventSchema = z.object({
  id: z.string(),
  streamId: z.string(),
  ts: z.date(),
  type: ImportantEventTypeSchema,
  title: z.string(),
  detail: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.date(),
});
export type ImportantEvent = z.infer<typeof ImportantEventSchema>;

/** Input shape the backend recorder accepts (id/createdAt assigned at write). */
export const RecordImportantEventSchema = z.object({
  streamId: z.string(),
  ts: z.date(),
  type: ImportantEventTypeSchema,
  title: z.string(),
  detail: z.record(z.string(), z.unknown()).optional(),
});
export type RecordImportantEventInput = z.infer<
  typeof RecordImportantEventSchema
>;

/**
 * Keyset page cursor for the important-events timeline. Ordering is
 * `(ts DESC, id DESC)`, so the cursor carries BOTH the timestamp and the id of
 * the last row on the page: paging on `ts` alone would skip or repeat rows that
 * share a millisecond (cap/rate events fire in bursts at the same `ts`).
 */
export const ImportantEventCursorSchema = z.object({
  ts: z.coerce.date(),
  id: z.string().min(1).max(MAX_RESOURCE_ID_CHARS),
});
export type ImportantEventCursor = z.infer<typeof ImportantEventCursorSchema>;

export const ListImportantEventsSchema = z.object({
  streamId: MetricStreamIdSchema,
  cursor: ImportantEventCursorSchema.optional(),
  limit: z.number().int().min(1).max(200).default(50),
});
export type ListImportantEvents = z.infer<typeof ListImportantEventsSchema>;

export const ListImportantEventsResultSchema = z.object({
  events: z.array(ImportantEventSchema),
  nextCursor: ImportantEventCursorSchema.nullable(),
});
export type ListImportantEventsResult = z.infer<
  typeof ListImportantEventsResultSchema
>;

// =============================================================================
// ACTIVITY + OVERVIEW
// =============================================================================

export const StreamActivitySchema = z.object({
  streamId: z.string(),
  lastReceivedAt: z.date().nullable(),
  approxDatapointsPerMinute: z.number(),
  droppedSeriesCount: z.number(),
  droppedDatapointsCount: z.number(),
  /**
   * Datapoints a SATELLITE dropped from its bounded in-transit buffer during a
   * disconnect / slow-consumer episode, attributed to this stream via each
   * forwarded batch's per-group `droppedByGroup`. A distinct failure mode from
   * the cardinality-cap (`droppedSeriesCount`) and buffer-full
   * (`droppedDatapointsCount`) drops - this is telemetry that never reached core
   * at all. Cumulative.
   */
  droppedInTransitCount: z.number(),
});
export type StreamActivity = z.infer<typeof StreamActivitySchema>;

export const StreamOverviewSchema = z.object({
  stream: MetricStreamSchema,
  activity: StreamActivitySchema.nullable(),
  /** Distinct series currently registered for the stream. */
  seriesCount: z.number(),
  /** The stream's configured `seriesCap`, for cap-usage tone/warnings. */
  seriesCap: z.number(),
  /** Top metric names by series count, for the overview card. */
  topMetrics: z.array(MetricNameInfoSchema),
});
export type StreamOverview = z.infer<typeof StreamOverviewSchema>;

// =============================================================================
// PICKER (dynamic options for the healthcheck strategy config + future pickers)
// =============================================================================

export const StreamForPickerSchema = z.object({
  id: z.string(),
  name: z.string(),
});
export type StreamForPicker = z.infer<typeof StreamForPickerSchema>;

// =============================================================================
// STREAM SUMMARIES (batch row data for the streams list page)
// =============================================================================

/**
 * One row of the streams-list summary.
 *
 * IMPORTANT: the identifier field MUST be `id` (the stream id). The RLAC
 * `listFilter` post-filter keys every list item on `item.id` (see
 * `.claude/rules/rlac.md`); a `streamId`-named field would leave `id` undefined
 * and the filter would drop every row for a team-scoped caller.
 */
export const MetricStreamSummarySchema = z.object({
  /** The stream id (drives the `listFilter` RLAC filter). */
  id: z.string(),
  lastReceivedAt: z.date().nullable(),
  approxDatapointsPerMinute: z.number(),
  /** Distinct series currently registered. */
  seriesCount: z.number(),
  /** The stream's configured cardinality cap. */
  seriesCap: z.number(),
  /** Total series dropped due to the cardinality cap (cumulative). */
  droppedSeriesCount: z.number(),
});
export type MetricStreamSummary = z.infer<typeof MetricStreamSummarySchema>;

export const ListStreamSummariesResultSchema = z.object({
  summaries: z.array(MetricStreamSummarySchema),
});
export type ListStreamSummariesResult = z.infer<
  typeof ListStreamSummariesResultSchema
>;

// =============================================================================
// HEALTH-CHECK CONFIG SCHEMAS
// =============================================================================

/**
 * The PARSED shape of the `metricstream` health-check STRATEGY config. The
 * backend builds an ANNOTATED equivalent (a `configString` with
 * `x-options-resolver: metricstreamStreamId`) that parses to this shape; the
 * annotations reference the resolver-name constants in `./health-resolvers`.
 */
export const MetricStreamStrategyConfigSchema = z.object({
  streamId: z.string().min(1),
});
export type MetricStreamStrategyConfig = z.infer<
  typeof MetricStreamStrategyConfigSchema
>;

// =============================================================================
// METRIC-WINDOW RATIO (numerator / denominator)
// =============================================================================

/**
 * The aggregates of a selection that a ratio can divide. They are the
 * `metric-window` result fields of the same name, computed for each side over
 * the SAME whole-minute window: `increase` / `ratePerSecond` use the
 * reset-aware counter math, the value fields the multi-series folds.
 */
export const RATIO_OPERAND_FIELDS = [
  "increase",
  "ratePerSecond",
  "lastValue",
  "avgValue",
  "maxValue",
  "minValue",
] as const;
export const RatioOperandFieldSchema = z.enum(RATIO_OPERAND_FIELDS);
export type RatioOperandField = z.infer<typeof RatioOperandFieldSchema>;

/** How each ratio operand reads in a form. */
export const RATIO_OPERAND_FIELD_LABELS: Record<RatioOperandField, { label: string; description: string }> = {
  increase: { label: "Increase", description: "Counter increase over the window (reset-aware)." },
  ratePerSecond: { label: "Rate per second", description: "Counter increase per second." },
  lastValue: { label: "Last value", description: "Latest gauge value." },
  avgValue: { label: "Average", description: "Average gauge value over the window." },
  maxValue: { label: "Maximum", description: "Highest gauge value over the window." },
  minValue: { label: "Minimum", description: "Lowest gauge value over the window." },
};

/**
 * Operands that only mean something for a COUNTER: on a gauge they are always
 * 0, so a ratio over them could never fire. Validation rejects that pairing.
 */
export const COUNTER_ONLY_RATIO_FIELDS: readonly RatioOperandField[] = [
  "increase",
  "ratePerSecond",
];

/**
 * The optional DENOMINATOR selection of a `metric-window` collector. Setting
 * `denominatorMetricName` turns the collector into a ratio check: the existing
 * result fields keep describing the numerator selection (`metricName` +
 * `labelFilters`), and `ratio` = numerator `numeratorField` / denominator
 * `denominatorField`. The fields are flat (not a nested `ratio` object) so the
 * check editor can render them with the same pickers as the numerator.
 */
export const metricWindowRatioConfigShape = {
  denominatorMetricName: z.string().max(MAX_METRIC_NAME_CHARS).optional(),
  denominatorLabelFilters: z
    .array(LabelFilterSchema)
    .max(MAX_LABEL_FILTERS)
    .default([]),
  numeratorField: RatioOperandFieldSchema.optional(),
  denominatorField: RatioOperandFieldSchema.optional(),
  minDenominator: z.number().min(0).optional(),
  /**
   * Optional label key: also compute the ratio PER VALUE of this label (e.g.
   * `procedure`), with `minDenominator` applied per group, and report the worst
   * group. Series without the label are left out of the groups (they still
   * count towards the overall `ratio`).
   */
  groupBy: z.string().max(MAX_LABEL_CHARS).optional(),
};

/** A ratio config problem, with a path relative to the collector config. */
export interface RatioConfigIssue {
  path: Array<string | number>;
  message: string;
}

/** True when the collector config asks for a ratio (a denominator is set). */
export function isRatioEnabled({
  denominatorMetricName,
}: {
  denominatorMetricName?: string;
}): boolean {
  return (denominatorMetricName ?? "").trim().length > 0;
}

/**
 * Structural ratio rules that need no stream data. With a denominator, both
 * operand fields are REQUIRED (there is no safe default: `increase` is right
 * for counters and always 0 for gauges). Fields left over without a
 * denominator are tolerated here so clearing the denominator in the editor
 * never blocks a save; the semantic validator (`validateConfiguration`)
 * reports them instead.
 */
export function collectRatioConfigIssues(config: {
  denominatorMetricName?: string;
  numeratorField?: RatioOperandField;
  denominatorField?: RatioOperandField;
}): RatioConfigIssue[] {
  if (!isRatioEnabled(config)) return [];
  const issues: RatioConfigIssue[] = [];
  if (!config.numeratorField) {
    issues.push({
      path: ["numeratorField"],
      message:
        "Choose which aggregate of the numerator selection to divide (increase or ratePerSecond for counters, lastValue/avgValue/maxValue/minValue for gauges).",
    });
  }
  if (!config.denominatorField) {
    issues.push({
      path: ["denominatorField"],
      message:
        "Choose which aggregate of the denominator selection to divide by (increase or ratePerSecond for counters, lastValue/avgValue/maxValue/minValue for gauges).",
    });
  }
  return issues;
}

/**
 * Ratio rules that need the metrics' TYPES from the stream's name registry:
 * a counter-only operand (`increase`, `ratePerSecond`) on a gauge is always 0
 * and is rejected. A metric the stream has not seen yet (type `null`) is not
 * judged. Also flags operand fields set without a denominator (the ratio is
 * then not computed, which is easy to miss in a drafted config).
 */
export function collectRatioTypeIssues({
  config,
  numeratorType,
  denominatorType,
}: {
  config: {
    denominatorMetricName?: string;
    denominatorLabelFilters?: LabelFilter[];
    numeratorField?: RatioOperandField;
    denominatorField?: RatioOperandField;
    minDenominator?: number;
    groupBy?: string;
  };
  numeratorType: MetricType | null;
  denominatorType: MetricType | null;
}): RatioConfigIssue[] {
  if (!isRatioEnabled(config)) {
    const leftovers = [
      config.numeratorField === undefined ? undefined : "numeratorField",
      config.denominatorField === undefined ? undefined : "denominatorField",
      config.minDenominator === undefined ? undefined : "minDenominator",
      (config.groupBy ?? "").trim().length > 0 ? "groupBy" : undefined,
      (config.denominatorLabelFilters ?? []).length > 0
        ? "denominatorLabelFilters"
        : undefined,
    ].filter((key): key is string => key !== undefined);
    return leftovers.map((key) => ({
      path: [key],
      message: `"${key}" only applies to a ratio. Set "denominatorMetricName" to compute a ratio, or remove "${key}".`,
    }));
  }
  const issues: RatioConfigIssue[] = [];
  const check = ({
    field,
    type,
    path,
    side,
  }: {
    field: RatioOperandField | undefined;
    type: MetricType | null;
    path: string;
    side: string;
  }) => {
    if (field && type === "gauge" && COUNTER_ONLY_RATIO_FIELDS.includes(field)) {
      issues.push({
        path: [path],
        message: `The ${side} metric is a gauge, so "${field}" is always 0. Use lastValue, avgValue, maxValue or minValue for a gauge; ${COUNTER_ONLY_RATIO_FIELDS.join(" and ")} are for counters.`,
      });
    }
  };
  check({
    field: config.numeratorField,
    type: numeratorType,
    path: "numeratorField",
    side: "numerator",
  });
  check({
    field: config.denominatorField,
    type: denominatorType,
    path: "denominatorField",
    side: "denominator",
  });
  return issues;
}

/**
 * The PARSED shape of the single `metric-window` COLLECTOR config. The backend
 * builds the ANNOTATED equivalent:
 *
 * - `metricName`: a searchable dropdown (`x-options-resolver:
 *   metricstreamMetricName`, `x-searchable: true`).
 * - `labelFilters`: an ARRAY of `{ key, value }` objects. Each item's `key`
 *   carries `x-options-resolver: metricstreamLabelKey` and each `value` carries
 *   `x-options-resolver: metricstreamLabelValue` with
 *   `x-depends-on: ["metricName", "key"]`. This relies on the DynamicForm
 *   row-scoped-formValues capability so the `value` resolver reads its own row's
 *   `key` alongside the top-level `metricName` (UI investigation outcome (b)).
 * - `windowSeconds`: optional; same complete-minutes + in-progress-minute
 *   window semantics as logstream. Absent -> collector default.
 *
 * The label filters are EXACT-MATCH: a series matches when it carries every
 * `key=value` pair (extra labels on the series are ignored).
 */
export const MetricWindowCollectorConfigSchema = z
  .object({
    metricName: z.string().min(1).max(MAX_METRIC_NAME_CHARS),
    labelFilters: z.array(LabelFilterSchema).max(MAX_LABEL_FILTERS).default([]),
    windowSeconds: z.number().int().min(60).max(86_400).optional(),
    ...metricWindowRatioConfigShape,
  })
  .superRefine((config, ctx) => {
    for (const issue of collectRatioConfigIssues(config)) {
      ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
    }
  });
export type MetricWindowCollectorConfig = z.infer<
  typeof MetricWindowCollectorConfigSchema
>;

/**
 * The `metric-window` collector RESULT fields. Numeric, chart-annotated. Aggregated
 * across all series matching the `(metricName, labelFilters)` selection over the
 * window: `min` of mins, `max` of maxs, sum-weighted `avg`, `last` = latest
 * `lastTs`. `ratePerSecond`/`increase` are counters-only (0 for gauges).
 * `secondsSinceLastSample` falls back to stream age when the selection was never
 * seen (the logstream staleness lesson).
 */
export const MetricWindowResultSchema = z.object({
  lastValue: z.number(),
  avgValue: z.number(),
  minValue: z.number(),
  maxValue: z.number(),
  sampleCount: z.number(),
  seriesCount: z.number(),
  ratePerSecond: z.number(),
  increase: z.number(),
  secondsSinceLastSample: z.number(),
  /**
   * numerator / denominator when the collector is a ratio check and the ratio
   * was evaluated; 0 otherwise (see `ratioEvaluated`). Absent for a plain
   * (non-ratio) collector.
   */
  ratio: z.number().optional(),
  /**
   * False when the ratio was skipped: the denominator selection had no samples,
   * or its value was 0 or below `minDenominator`.
   */
  ratioEvaluated: z.boolean().optional(),
  /** The denominator aggregate the ratio divided by (0 when no samples). */
  denominatorValue: z.number().optional(),
  /** Samples the denominator selection covered over the window. */
  denominatorSampleCount: z.number().optional(),
  /**
   * `groupBy` ratios only: the label value with the highest evaluated ratio,
   * or "" when no group was evaluated.
   */
  worstGroup: z.string().optional(),
  /** `groupBy` ratios only: that group's ratio (0 when no group was evaluated). */
  worstGroupRatio: z.number().optional(),
  /**
   * `groupBy` ratios only: how many groups passed `minDenominator` and were
   * evaluated. 0 also when no series carries the `groupBy` label.
   */
  groupsEvaluated: z.number().optional(),
});
export type MetricWindowResult = z.infer<typeof MetricWindowResultSchema>;
