/**
 * Pure logic of the `metricstream.metric` dashboard data source: the stored
 * query schema, bucket -> series mapping (aggregation math incl. counter
 * rates), unit mapping, read planning and frame assembly. No React,
 * no IO - the hook (`useMetricQueryData`) only wires queries to these.
 */
import type { MetricQuery } from "./dashboard-data-source";
import {
  MAX_LABEL_FILTERS,
  type BucketGrain,
  type CounterKind,
  type GetMetricBuckets,
  type GetMetricBucketsByLabel,
  type GetMetricBucketsByLabelResult,
  type GetMetricBucketsResult,
  type LabelFilter,
  type MetricAggregation,
  type MetricBucketPoint,
  type MetricType,
} from "./schemas";
import type {
  DashboardUnit,
  DataFrame,
  TimeSeries,
  TimeSeriesPoint,
} from "@checkstack/dashboards-common";

// =============================================================================
// QUERY SCHEMA
// =============================================================================

export function defaultMetricQuery(): MetricQuery {
  return {
    streamId: "",
    metricName: "",
    labelFilters: [],
    aggregation: "avg",
    groupBy: "",
  };
}

/** Max filter rows the editor may hold (one slot is reserved for a group-by). */
export function maxEditableLabelFilters({
  groupBy,
}: {
  groupBy: string;
}): number {
  return groupBy ? MAX_LABEL_FILTERS - 1 : MAX_LABEL_FILTERS;
}

// =============================================================================
// DESCRIBE
// =============================================================================

/** One-line summary, e.g. `avg(http_requests_total{method="GET"}) by status`. */
export function describeMetricQuery({ query }: { query: MetricQuery }): string {
  if (!query.metricName) return "No metric selected";
  const filters = completeLabelFilters({ filters: query.labelFilters });
  const selector =
    filters.length > 0
      ? `{${filters.map((f) => `${f.key}="${f.value}"`).join(", ")}}`
      : "";
  const base = `${query.aggregation}(${query.metricName}${selector})`;
  return query.groupBy ? `${base} by ${query.groupBy}` : base;
}

// =============================================================================
// READ PLANNING
// =============================================================================

/** Drop rows without a key (still being edited). */
export function completeLabelFilters({
  filters,
}: {
  filters: ReadonlyArray<{ key: string; value: string }>;
}): LabelFilter[] {
  return filters
    .filter((f) => f.key.trim().length > 0)
    .map((f) => ({ key: f.key, value: f.value }));
}

/** The value a filter pins the group-by key to, if any. */
export function pinnedGroupValue({
  query,
}: {
  query: MetricQuery;
}): string | undefined {
  if (!query.groupBy) return undefined;
  return completeLabelFilters({ filters: query.labelFilters }).find(
    (f) => f.key === query.groupBy,
  )?.value;
}

/** The one bucket read a query needs. */
export type MetricReadPlan =
  | {
      kind: "single";
      /** Stable series id within the frame. */
      id: string;
      /** Legend name: the metric name, or `key=value` for a pinned group. */
      name: string;
      input: GetMetricBuckets;
    }
  | { kind: "byLabel"; input: GetMetricBucketsByLabel };

/**
 * Plan the bucket read: one aggregate without a group-by or when a filter pins
 * the group to one value, else one read split by the label on the server. The
 * server sees every value, so it can keep the largest ones and add up the rest.
 * Undefined while the query is incomplete.
 */
export function planMetricRead({
  query,
  from,
  to,
  grain,
}: {
  query: MetricQuery;
  from: Date;
  to: Date;
  grain: BucketGrain;
}): MetricReadPlan | undefined {
  if (!query.streamId || !query.metricName) return undefined;
  const input: GetMetricBuckets = {
    streamId: query.streamId,
    metricName: query.metricName,
    from,
    to,
    grain,
    labelFilters: completeLabelFilters({ filters: query.labelFilters }).slice(
      0,
      MAX_LABEL_FILTERS,
    ),
  };
  if (!query.groupBy) {
    return { kind: "single", id: "metric", name: query.metricName, input };
  }
  const pinned = pinnedGroupValue({ query });
  if (pinned !== undefined) {
    return {
      kind: "single",
      id: `group:${pinned}`,
      name: `${query.groupBy}=${pinned}`,
      input,
    };
  }
  return {
    kind: "byLabel",
    input: { ...input, groupBy: query.groupBy, aggregation: query.aggregation },
  };
}

/** The series of a read planned with {@link planMetricRead}, "Other" last. */
export function metricReadSeries({
  plan,
  data,
}:
  | {
      plan: Extract<MetricReadPlan, { kind: "single" }>;
      data: GetMetricBucketsResult | undefined;
    }
  | {
      plan: Extract<MetricReadPlan, { kind: "byLabel" }>;
      data: GetMetricBucketsByLabelResult | undefined;
    }): MetricSeriesResult[] {
  if (data === undefined) return [];
  if (!("groups" in data)) {
    return plan.kind === "single" ? [{ id: plan.id, name: plan.name, data }] : [];
  }
  if (plan.kind === "single") return [];
  const { grain } = data;
  return [
    ...data.groups.map(({ value, points }) => ({
      id: value === null ? "no-label" : `group:${value}`,
      name: `${plan.input.groupBy}=${value ?? "(none)"}`,
      data: { grain, points },
    })),
    ...(data.other === null
      ? []
      : [
          {
            id: "other",
            name: `Other (${data.other.valueCount})`,
            otherCount: data.other.valueCount,
            data: { grain, points: data.other.points },
          },
        ]),
  ];
}

// =============================================================================
// BUCKET -> VALUE
// =============================================================================

const GRAIN_MS: Record<BucketGrain, number> = {
  minute: 60_000,
  hour: 3_600_000,
};

/** Safety cap on filled axis buckets (mirrors `lib/metric-series`). */
const MAX_FILLED_BUCKETS = 3000;

export interface MetricKind {
  /** `null` when the metric's type is not (yet) known. */
  type: MetricType | null;
  counterKind: CounterKind | null;
}

/** Plain (non-rate) per-bucket reading; null = "no sample", never zero. */
export function readAggregate({
  point,
  aggregation,
}: {
  point: MetricBucketPoint;
  aggregation: Exclude<MetricAggregation, "rate">;
}): number | null {
  switch (aggregation) {
    case "avg": {
      return point.count > 0 ? point.sum / point.count : null;
    }
    case "sum": {
      return point.count > 0 ? point.sum : null;
    }
    case "min": {
      return point.min;
    }
    case "max": {
      return point.max;
    }
    case "last": {
      return point.last;
    }
    case "count": {
      return point.count;
    }
  }
}

/**
 * Per-second rate per bucket, following the backend's counter semantics
 * (`metricstream-backend/src/health/window.ts`):
 *
 * - DELTA counters: the bucket's summed increments (`deltaSum`) over the
 *   bucket width.
 * - CUMULATIVE counters (and counters / metrics of unknown flavor): the
 *   bucket's `increasePerSecond`. The server computes it per series (each counter diffed against its own previous bucket,
 *   reset-aware) and sums it, so a selection matching several series (e.g. one
 *   per status code or pod) yields their combined rate. Never difference the
 *   bucket-wide `last`: it is whichever series reported last, so successive
 *   buckets can compare unrelated counters.
 * - GAUGES: rate is undefined -> null (the editor hints at this).
 *
 * An empty bucket (no samples) is null - a gap, not a zero rate.
 */
export function computeRates({
  points,
  grain,
  kind,
}: {
  points: ReadonlyArray<MetricBucketPoint>;
  grain: BucketGrain;
  kind: MetricKind;
}): Array<{ t: number; v: number | null }> {
  const sorted = [...points].toSorted(
    (a, b) => a.bucketStart.getTime() - b.bucketStart.getTime(),
  );
  if (kind.type === "gauge") {
    return sorted.map((p) => ({ t: p.bucketStart.getTime(), v: null }));
  }
  const seconds = GRAIN_MS[grain] / 1000;
  const isDelta = kind.type === "counter" && kind.counterKind === "delta";
  return sorted.map((p) => ({
    t: p.bucketStart.getTime(),
    v:
      p.count > 0
        ? isDelta
          ? p.deltaSum / seconds
          : (p.increasePerSecond ?? p.increase / seconds)
        : null,
  }));
}

/** The present buckets' values for one aggregation, oldest first. */
export function bucketValues({
  points,
  aggregation,
  grain,
  kind,
}: {
  points: ReadonlyArray<MetricBucketPoint>;
  aggregation: MetricAggregation;
  grain: BucketGrain;
  kind: MetricKind;
}): Array<{ t: number; v: number | null }> {
  if (aggregation === "rate") return computeRates({ points, grain, kind });
  return [...points]
    .toSorted((a, b) => a.bucketStart.getTime() - b.bucketStart.getTime())
    .map((point) => ({
      t: point.bucketStart.getTime(),
      v: readAggregate({ point, aggregation }),
    }));
}

/**
 * Spread values across the full `[from, to]` bucket axis. Absent buckets are
 * `null` (a gap) - except for `count`, where an absent bucket genuinely means
 * zero samples. Degenerate / pathological axes fall back to the sparse values.
 */
export function fillBucketAxis({
  values,
  grain,
  from,
  to,
  emptyValue,
}: {
  values: ReadonlyArray<{ t: number; v: number | null }>;
  grain: BucketGrain;
  from: Date;
  to: Date;
  emptyValue: number | null;
}): TimeSeriesPoint[] {
  const span = GRAIN_MS[grain];
  const byStart = new Map<number, number | null>();
  for (const { t, v } of values) byStart.set(t, v);

  const first = Math.floor(from.getTime() / span) * span;
  const last = Math.floor(to.getTime() / span) * span;
  const bucketCount = Math.floor((last - first) / span) + 1;
  if (bucketCount <= 1 || bucketCount > MAX_FILLED_BUCKETS) {
    return [...byStart.entries()]
      .toSorted(([a], [b]) => a - b)
      .map(([t, v]) => ({ t, v }));
  }
  const out: TimeSeriesPoint[] = [];
  for (let t = first; t <= last; t += span) {
    out.push({ t, v: byStart.has(t) ? (byStart.get(t) ?? null) : emptyValue });
  }
  return out;
}

// =============================================================================
// UNITS
// =============================================================================

const UNIT_ALIASES: Record<string, DashboardUnit> = {
  s: "s",
  sec: "s",
  secs: "s",
  second: "s",
  seconds: "s",
  ms: "ms",
  millisecond: "ms",
  milliseconds: "ms",
  by: "bytes",
  byte: "bytes",
  bytes: "bytes",
  "%": "percent",
  percent: "percent",
};

/** Prometheus-style name suffixes that carry the base unit. */
const NAME_SUFFIX_UNITS: ReadonlyArray<[string, DashboardUnit]> = [
  ["_milliseconds", "ms"],
  ["_seconds", "s"],
  ["_bytes", "bytes"],
  ["_percent", "percent"],
];

/**
 * Map a metric's declared unit (or, without one, its Prometheus name suffix)
 * onto a dashboard unit. Unknown units return `undefined` rather than a
 * misleading guess. `_count` / `_bucket` metrics are counts, never the base
 * unit of their histogram (`http_duration_seconds_count` is not seconds).
 */
export function mapMetricUnit({
  unit,
  metricName,
}: {
  unit: string | null | undefined;
  metricName: string;
}): DashboardUnit | undefined {
  const declared = unit?.trim().toLowerCase();
  if (declared) return UNIT_ALIASES[declared];
  let name = metricName.toLowerCase();
  if (name.endsWith("_count") || name.endsWith("_bucket")) return undefined;
  for (const suffix of ["_total", "_sum"]) {
    if (name.endsWith(suffix)) name = name.slice(0, -suffix.length);
  }
  return NAME_SUFFIX_UNITS.find(([suffix]) => name.endsWith(suffix))?.[1];
}

/**
 * The unit of the emitted series for an aggregation: the metric's unit for
 * value aggregations, `count` for the sample count, and a `/s` suffix for rates
 * (`bytes/s`, plain `/s` without a base unit).
 */
export function seriesUnit({
  aggregation,
  baseUnit,
}: {
  aggregation: MetricAggregation;
  baseUnit: DashboardUnit | undefined;
}): DashboardUnit | undefined {
  if (aggregation === "count") return "count";
  if (aggregation === "rate") return baseUnit ? `${baseUnit}/s` : "/s";
  return baseUnit;
}

// =============================================================================
// FRAME ASSEMBLY
// =============================================================================

/** The buckets of one series. */
export interface MetricSeriesResult {
  id: string;
  name: string;
  /** Set on "Other": how many label values it adds up. */
  otherCount?: number;
  data: { grain: BucketGrain; points: MetricBucketPoint[] };
}

/** What a chart of a read with a `seriesLimit` says. */
export function seriesLimitNotice({ seriesLimit }: { seriesLimit: number }): string {
  return `Covers ${seriesLimit.toLocaleString("en-US")} series, the metric has more. Add a label filter.`;
}

/** Assemble one timeseries frame; no series yields no frame. */
export function buildMetricFrames({
  results,
  aggregation,
  kind,
  unit,
  metricName,
  from,
  to,
  seriesLimit,
}: {
  results: ReadonlyArray<MetricSeriesResult>;
  aggregation: MetricAggregation;
  kind: MetricKind;
  unit: string | null | undefined;
  metricName: string;
  from: Date;
  to: Date;
  /** `seriesLimit` of the read. */
  seriesLimit?: number;
}): DataFrame[] {
  const resolvedUnit = seriesUnit({
    aggregation,
    baseUnit: mapMetricUnit({ unit, metricName }),
  });
  const series: TimeSeries[] = [];
  for (const { id, name, otherCount, data } of results) {
    const values = bucketValues({
      points: data.points,
      aggregation,
      grain: data.grain,
      kind,
    });
    series.push({
      id,
      name,
      ...(resolvedUnit === undefined ? {} : { unit: resolvedUnit }),
      ...(aggregation === "sum" ? { additive: true } : {}),
      ...(otherCount === undefined ? {} : { otherCount }),
      points: fillBucketAxis({
        values,
        grain: data.grain,
        from,
        to,
        emptyValue: aggregation === "count" ? 0 : null,
      }),
    });
  }
  if (series.length === 0) return [];
  return [
    {
      kind: "timeseries",
      series,
      ...(seriesLimit === undefined ? {} : { notice: seriesLimitNotice({ seriesLimit }) }),
    },
  ];
}
