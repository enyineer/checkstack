import { countLabel } from "@checkstack/common";
import type {
  TableFrame,
  TimeSeries,
  TimeSeriesFrame,
} from "@checkstack/dashboards-common";
import type { TracesQueryMode } from "./dashboard-data-source";
import type { BucketGrain, TraceOpBucket, TraceSummary } from "./schemas";

/**
 * Pure frame mapping of the `tracestream.traces` dashboard data source. The
 * signed-in panel and the wall-screen snapshot reader share it.
 *
 * Wall screens are anonymous: they NEVER receive a trace id, span attribute or
 * span event. The bucketed modes are already aggregates (served as is); the
 * trace LIST becomes {@link tracesToWallSummaryFrame}, which groups the recent
 * traces by service and operation and keeps only counts and durations.
 */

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

export type OpBucketMode = Exclude<TracesQueryMode, "traces">;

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

/** Columns of the wall summary of a trace list: no trace id, no timestamps. */
export const TRACE_WALL_SUMMARY_COLUMNS: TableFrame["columns"] = [
  { key: "service", label: "Service", type: "string" },
  { key: "operation", label: "Operation", type: "string" },
  { key: "traces", label: "Traces", type: "number", unit: "count" },
  { key: "errors", label: "Errors", type: "number", unit: "count" },
  { key: "avgDuration", label: "Avg duration", type: "number", unit: "ms" },
  { key: "maxDuration", label: "Max duration", type: "number", unit: "ms" },
  { key: "status", label: "Status", type: "status" },
];

/** The label of the trace-list tile on a wall screen. */
export const TRACE_WALL_SUMMARY_LABEL =
  "Summary: recent traces grouped by service and operation. Trace ids are not shown on wall screens.";

/**
 * PURE: the wall form of a trace list. Groups the traces by root service and
 * root operation and keeps the counts, error counts and durations only; a
 * trace id, start time or span count never leaves this function. Groups with
 * errors come first, then the busiest, capped at `limit` rows. The notice says
 * what is missing: older traces that were not counted, or groups without a row.
 */
export function tracesToWallSummaryFrame({
  traces,
  limit,
  hasMore,
}: {
  traces: readonly TraceSummary[];
  limit: number;
  /** Whether the time range holds older traces than these. */
  hasMore: boolean;
}): TableFrame {
  const groups = new Map<
    string,
    {
      service: string;
      operation: string;
      traces: number;
      errors: number;
      durationSum: number;
      durationMax: number;
    }
  >();
  for (const trace of traces) {
    const service = trace.rootServiceName ?? "";
    const operation = trace.rootSpanName ?? "";
    const key = `${service}\u0000${operation}`;
    const group = groups.get(key) ?? {
      service,
      operation,
      traces: 0,
      errors: 0,
      durationSum: 0,
      durationMax: 0,
    };
    group.traces += 1;
    if (trace.hasError) group.errors += 1;
    group.durationSum += trace.durationMs;
    group.durationMax = Math.max(group.durationMax, trace.durationMs);
    groups.set(key, group);
  }
  const rows = [...groups.values()]
    .toSorted(
      (a, b) =>
        b.errors - a.errors ||
        b.traces - a.traces ||
        a.service.localeCompare(b.service) ||
        a.operation.localeCompare(b.operation),
    )
    .slice(0, limit)
    .map((group) => ({
      service: group.service,
      operation: group.operation,
      traces: group.traces,
      errors: group.errors,
      avgDuration: group.durationSum / group.traces,
      maxDuration: group.durationMax,
      status: group.errors > 0 ? "unhealthy" : "healthy",
    }));
  const notices = [
    ...(hasMore ? [`Counts the newest ${countLabel({ count: traces.length, singular: "trace" })} only.`] : []),
    ...(rows.length < groups.size ? [`${rows.length} of ${countLabel({ count: groups.size, singular: "group" })} shown.`] : []),
  ];
  return {
    kind: "table",
    columns: TRACE_WALL_SUMMARY_COLUMNS,
    rows,
    ...(notices.length > 0 ? { notice: notices.join(" ") } : {}),
  };
}
