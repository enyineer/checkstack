/**
 * Pure logic of the `metricstream.metric` dashboard data source: the stored
 * query schema, bucket -> series mapping (aggregation math incl. counter
 * rates), unit mapping, group-by fan-out planning and frame assembly. No React,
 * no IO - the hook (`useMetricQueryData`) only wires queries to these.
 */
import {
  MAX_GROUP_BY_VALUES,
  MAX_LABEL_FILTERS,
  type BucketGrain,
  type MetricQuery,
  type MetricAggregation,
  type CounterKind,
  type GetMetricBuckets,
  type LabelFilter,
  type MetricBucketPoint,
  type MetricType,
} from "@checkstack/metricstream-common";
import type {
  DashboardUnit,
  DataFrame,
  TimeSeries,
  TimeSeriesPoint,
} from "@checkstack/dashboards-common";

// =============================================================================
// QUERY SCHEMA
// =============================================================================

export {
  METRIC_AGGREGATIONS,
  METRIC_AGGREGATION_LABELS,
  MAX_GROUP_BY_VALUES,
  MetricQueryLabelFilterSchema,
  MetricQuerySchema,
  type MetricAggregation,
  type MetricQuery,
} from "@checkstack/metricstream-common";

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
// FAN-OUT PLANNING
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

/**
 * The group values to fan out to. A filter on the group-by key itself pins the
 * group to that one value (no label-value lookup needed); otherwise the first
 * {@link MAX_GROUP_BY_VALUES} looked-up values are used.
 */
export function resolveGroupValues({
  query,
  labelValues,
}: {
  query: MetricQuery;
  labelValues: ReadonlyArray<string> | undefined;
}): string[] {
  if (!query.groupBy) return [];
  const pinned = pinnedGroupValue({ query });
  if (pinned !== undefined) return [pinned];
  if (!labelValues) return [];
  return [...new Set(labelValues)].slice(0, MAX_GROUP_BY_VALUES);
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

/** One planned bucket read and the series it becomes. */
export interface MetricSeriesPlan {
  /** Stable series id within the frame. */
  id: string;
  /** Legend name: the metric name, or `key=value` per group. */
  name: string;
  input: GetMetricBuckets;
}

/**
 * Plan the bucket reads: one aggregate read without a group-by, else one read
 * per group value (the base filters minus any filter on the group key, plus
 * `{ groupBy: value }`). Filters are capped to `MAX_LABEL_FILTERS` so the input
 * always passes the contract schema. Empty when the query is incomplete.
 */
export function planMetricSeries({
  query,
  groupValues,
  from,
  to,
  grain,
}: {
  query: MetricQuery;
  groupValues: ReadonlyArray<string>;
  from: Date;
  to: Date;
  grain: BucketGrain;
}): MetricSeriesPlan[] {
  if (!query.streamId || !query.metricName) return [];
  const base = completeLabelFilters({ filters: query.labelFilters });
  const common = {
    streamId: query.streamId,
    metricName: query.metricName,
    from,
    to,
    grain,
  };
  if (!query.groupBy) {
    return [
      {
        id: "metric",
        name: query.metricName,
        input: {
          ...common,
          labelFilters: base.slice(0, MAX_LABEL_FILTERS),
        },
      },
    ];
  }
  const others = base
    .filter((f) => f.key !== query.groupBy)
    .slice(0, MAX_LABEL_FILTERS - 1);
  return groupValues.map((value) => ({
    id: `group:${value}`,
    name: `${query.groupBy}=${value}`,
    input: {
      ...common,
      labelFilters: [...others, { key: query.groupBy, value }],
    },
  }));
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
 *   difference of successive bucket `last` values, reset-aware (a decrease
 *   means the counter restarted, so the post-reset value IS the increase),
 *   over the elapsed time between the two samples (`lastTs`, falling back to
 *   the bucket starts). The first bucket has no baseline -> null.
 * - GAUGES: rate is undefined -> null (the editor hints at this).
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
  if (kind.type === "counter" && kind.counterKind === "delta") {
    const seconds = GRAIN_MS[grain] / 1000;
    return sorted.map((p) => ({
      t: p.bucketStart.getTime(),
      v: p.count > 0 ? p.deltaSum / seconds : null,
    }));
  }
  const out: Array<{ t: number; v: number | null }> = [];
  let prev: { last: number; at: number } | null = null;
  for (const p of sorted) {
    const t = p.bucketStart.getTime();
    if (p.last === null) {
      out.push({ t, v: null });
      continue;
    }
    const at = p.lastTs ? p.lastTs.getTime() : t;
    if (prev === null) {
      out.push({ t, v: null });
    } else {
      const elapsedSeconds = (at - prev.at) / 1000;
      const increase = p.last < prev.last ? p.last : p.last - prev.last;
      out.push({ t, v: elapsedSeconds > 0 ? increase / elapsedSeconds : null });
    }
    prev = { last: p.last, at };
  }
  return out;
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

/** A bucket read for one planned series (`data` undefined = not loaded). */
export interface MetricSeriesResult {
  id: string;
  name: string;
  data: { grain: BucketGrain; points: MetricBucketPoint[] } | undefined;
}

/**
 * Assemble one timeseries frame from the planned reads. Series whose read has
 * not resolved yet are skipped; no loaded series yields no frame.
 */
export function buildMetricFrames({
  results,
  aggregation,
  kind,
  unit,
  metricName,
  from,
  to,
}: {
  results: ReadonlyArray<MetricSeriesResult>;
  aggregation: MetricAggregation;
  kind: MetricKind;
  unit: string | null | undefined;
  metricName: string;
  from: Date;
  to: Date;
}): DataFrame[] {
  const resolvedUnit = seriesUnit({
    aggregation,
    baseUnit: mapMetricUnit({ unit, metricName }),
  });
  const series: TimeSeries[] = [];
  for (const { id, name, data } of results) {
    if (!data) continue;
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
      points: fillBucketAxis({
        values,
        grain: data.grain,
        from,
        to,
        emptyValue: aggregation === "count" ? 0 : null,
      }),
    });
  }
  return series.length > 0 ? [{ kind: "timeseries", series }] : [];
}
