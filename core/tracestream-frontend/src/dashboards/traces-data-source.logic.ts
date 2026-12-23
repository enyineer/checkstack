import { countLabel } from "@checkstack/common";
import {
  TracesQuerySchema,
  type TracesQuery,
  type TracesQueryMode,
  type TraceSummary,
} from "@checkstack/tracestream-common";
import type { TableFrame } from "@checkstack/dashboards-common";

// =============================================================================
// QUERY SCHEMA
// =============================================================================

export {
  averageDurationMs,
  errorRatePercent,
  opBucketsToFrame,
  spansPerMinute,
} from "@checkstack/tracestream-common";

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
  hasMore,
}: {
  traces: TraceSummary[];
  /** Whether the time range holds older traces than these. */
  hasMore: boolean;
}): TableFrame {
  return {
    kind: "table",
    columns: TRACE_TABLE_COLUMNS,
    ...(hasMore
      ? { notice: `Newest ${countLabel({ count: traces.length, singular: "trace" })} shown, there are older ones.` }
      : {}),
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
