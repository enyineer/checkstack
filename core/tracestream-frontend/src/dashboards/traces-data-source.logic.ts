import {
  TracesQuerySchema,
  type TracesQuery,
  type TracesQueryMode,
  type BucketGrain,
  type TraceOpBucket,
  type TraceSummary,
} from "@checkstack/tracestream-common";
import type {
  TableFrame,
  TimeSeries,
  TimeSeriesFrame,
} from "@checkstack/dashboards-common";

// =============================================================================
// QUERY SCHEMA
// =============================================================================

export {
  TRACES_QUERY_MODES,
  TRACES_MODE_LABELS,
  TRACES_MAX_LIMIT,
  TracesQuerySchema,
  type TracesQueryMode,
  type TracesQuery,
} from "@checkstack/tracestream-common";

export function defaultTracesQuery(): TracesQuery {
  return TracesQuerySchema.parse({});
}

// =============================================================================
// OP BUCKETS -> TIME SERIES
// =============================================================================

const GRAIN_MS: Record<BucketGrain, number> = {
  minute: 60_000,
  hour: 3_600_000,
};

/** Spans in a bucket -> spans per minute, given the bucket grain. */
export function spansPerMinute({
  spanCount,
  grain,
}: {
  spanCount: number;
  grain: BucketGrain;
}): number {
  return spanCount / (GRAIN_MS[grain] / 60_000);
}

/** Error percentage of a bucket, `null` when it has no spans. */
export function errorRatePercent({
  spanCount,
  errorCount,
}: {
  spanCount: number;
  errorCount: number;
}): number | null {
  return spanCount > 0 ? (errorCount / spanCount) * 100 : null;
}

/** Mean span duration of a bucket, `null` when it has no spans. */
export function averageDurationMs({
  spanCount,
  durSumMs,
}: {
  spanCount: number;
  durSumMs: number;
}): number | null {
  return spanCount > 0 ? durSumMs / spanCount : null;
}

type OpBucketMode = Exclude<TracesQueryMode, "traces">;

/**
 * Op buckets -> the time series of a bucketed mode (oldest first):
 * - throughput: `spans/min` (unit `short`), normalized by the grain
 * - errors: error span `count`
 * - errorRate: `percent` (null for empty buckets)
 * - latency: `avg`, `p95` and `max` in `ms` (null for empty buckets)
 */
export function opBucketsToFrame({
  buckets,
  grain,
  mode,
}: {
  buckets: TraceOpBucket[];
  grain: BucketGrain;
  mode: OpBucketMode;
}): TimeSeriesFrame {
  const sorted = buckets
    .map((b) => ({ ...b, t: new Date(b.bucketStart).getTime() }))
    .toSorted((a, b) => a.t - b.t);

  const series = (
    id: string,
    name: string,
    unit: string,
    value: (b: (typeof sorted)[number]) => number | null,
  ): TimeSeries => ({
    id,
    name,
    unit,
    points: sorted.map((b) => ({ t: b.t, v: value(b) })),
  });

  switch (mode) {
    case "throughput": {
      return {
        kind: "timeseries",
        series: [
          series("throughput", "spans/min", "short", (b) =>
            spansPerMinute({ spanCount: b.spanCount, grain }),
          ),
        ],
      };
    }
    case "errors": {
      return {
        kind: "timeseries",
        series: [series("errors", "Errors", "count", (b) => b.errorCount)],
      };
    }
    case "errorRate": {
      return {
        kind: "timeseries",
        series: [series("errorRate", "Error rate", "percent", errorRatePercent)],
      };
    }
    case "latency": {
      return {
        kind: "timeseries",
        series: [
          series("avg", "avg", "ms", averageDurationMs),
          series("p95", "p95", "ms", (b) => (b.spanCount > 0 ? b.p95Ms : null)),
          series("max", "max", "ms", (b) =>
            b.spanCount > 0 ? b.durMaxMs : null,
          ),
        ],
      };
    }
  }
}

// =============================================================================
// TRACE SEARCH -> TABLE
// =============================================================================

export const TRACE_TABLE_COLUMNS: TableFrame["columns"] = [
  { key: "time", label: "Time", type: "time" },
  { key: "service", label: "Service", type: "string" },
  { key: "operation", label: "Operation", type: "string" },
  { key: "duration", label: "Duration", type: "number", unit: "ms" },
  { key: "spans", label: "Spans", type: "number" },
  { key: "status", label: "Status", type: "status" },
  { key: "traceId", label: "Trace ID", type: "string" },
];

/** Trace summaries -> a table frame (one row per trace). */
export function tracesToTableFrame({
  traces,
}: {
  traces: TraceSummary[];
}): TableFrame {
  return {
    kind: "table",
    columns: TRACE_TABLE_COLUMNS,
    rows: traces.map((t) => ({
      time: new Date(t.startTs).getTime(),
      service: t.rootServiceName ?? "",
      operation: t.rootSpanName ?? "",
      duration: t.durationMs,
      spans: t.spanCount,
      status: t.hasError ? "unhealthy" : "healthy",
      traceId: t.traceId,
    })),
  };
}

// =============================================================================
// SUMMARY
// =============================================================================

const MODE_SUMMARY: Record<TracesQueryMode, string> = {
  throughput: "throughput",
  errors: "errors",
  errorRate: "error rate",
  latency: "latency",
  traces: "traces",
};

/** One-line summary, e.g. `error rate · checkout/POST /pay`. */
export function describeTracesQuery({ query }: { query: TracesQuery }): string {
  if (!query.streamId) return "No stream selected";
  const mode =
    query.mode === "traces" && query.onlyErrors
      ? "error traces"
      : MODE_SUMMARY[query.mode];
  const target = query.serviceName
    ? query.spanName
      ? `${query.serviceName}/${query.spanName}`
      : query.serviceName
    : query.spanName || "all services";
  return `${mode} · ${target}`;
}
