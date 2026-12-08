import { buildExploreQueryHref } from "@checkstack/dashboards-common";
import {
  TraceStatusFilterSchema,
  type StreamTraceSummary,
} from "@checkstack/tracestream-common";
import type {
  SignalsFilters,
  SignalsTabCount,
  StreamScopeInput,
} from "@checkstack/telemetry-common";

/** Filter keys the Traces tab honours. */
export const TRACES_SIGNALS_FILTERS = [
  "system",
  "stream",
  "service",
  "status",
  "trace",
] as const;

/** The stream scope of the multi-stream reads (explicit streams win). */
export function toTraceStreamScope({
  filters,
}: {
  filters: Pick<SignalsFilters, "system" | "stream">;
}): StreamScopeInput {
  const scope: StreamScopeInput = {};
  if (filters.stream.length > 0) scope.streamIds = filters.stream;
  if (filters.system.length > 0) scope.systemIds = filters.system;
  return scope;
}

/** Input of `searchTracesAcrossStreams` for the current filters and window. */
export function toTraceSearchInput({
  filters,
  from,
  to,
  limit,
}: {
  filters: SignalsFilters;
  from: string;
  to: string;
  limit: number;
}) {
  const status = TraceStatusFilterSchema.safeParse(filters.status);
  return {
    ...toTraceStreamScope({ filters }),
    from: new Date(from),
    to: new Date(to),
    limit,
    ...(filters.service ? { serviceName: filters.service } : {}),
    ...(status.success ? { status: status.data } : {}),
    ...(filters.trace ? { traceId: filters.trace } : {}),
  };
}

/**
 * The trace to open: when the `trace` filter is set and a search hit carries
 * it, open that hit's stream (a trace id may in theory repeat across streams;
 * the newest hit wins).
 */
export function selectedTrace({
  filters,
  traces,
}: {
  filters: Pick<SignalsFilters, "trace">;
  traces: readonly StreamTraceSummary[];
}): StreamTraceSummary | undefined {
  if (!filters.trace) return undefined;
  return traces.find((trace) => trace.traceId === filters.trace);
}

/**
 * "Open as query" for the Traces tab: a `tracestream.traces` latency query,
 * offered when the view covers exactly one stream.
 */
export function tracesOpenAsQueryHref({
  filters,
  coveredStreamIds,
}: {
  filters: SignalsFilters;
  coveredStreamIds: readonly string[];
}): string | undefined {
  if (coveredStreamIds.length !== 1) return undefined;
  const [streamId] = coveredStreamIds;
  if (!streamId) return undefined;
  return buildExploreQueryHref({
    dataSourceId: "tracestream.traces",
    query: {
      streamId,
      mode: filters.status === "error" ? "errors" : "latency",
      serviceName: filters.service ?? "",
      spanName: "",
      onlyErrors: filters.status === "error",
      limit: 50,
    },
    ...(filters.system.length === 1 ? { systemId: filters.system[0] } : {}),
  });
}

/**
 * The count on the Signals "Traces" tab, from the stream summaries
 * (one batched read): streams readable, and how many saw error traces in the last 24 hours.
 */
export function tracesTabCount({
  summaries,
}: {
  summaries: ReadonlyArray<{ errorTraces24h: number }>;
}): SignalsTabCount {
  return {
    total: summaries.length,
    problems: summaries.filter((summary) => summary.errorTraces24h > 0).length,
  };
}
