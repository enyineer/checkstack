import { buildExploreQueryHref } from "@checkstack/dashboards-common";
import {
  TraceStatusFilterSchema,
  type StreamTraceSummary,
} from "@checkstack/tracestream-common";
import {
  buildSignalsStreamScope,
  type SignalsFilters,
  type StreamScopeInput,
} from "@checkstack/telemetry-common";

/** Filter keys the Traces tab honors. */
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
  environmentId,
}: {
  filters: Pick<SignalsFilters, "system" | "stream">;
  environmentId?: string | undefined;
}): StreamScopeInput {
  return buildSignalsStreamScope({ filters, environmentId });
}

/** Input of `searchTracesAcrossStreams` for the current filters and window. */
export function toTraceSearchInput({
  filters,
  environmentId,
  from,
  to,
  limit,
}: {
  filters: SignalsFilters;
  environmentId?: string | undefined;
  from: string;
  to: string;
  limit: number;
}) {
  const status = TraceStatusFilterSchema.safeParse(filters.status);
  return {
    ...toTraceStreamScope({ filters, environmentId }),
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
 * offered when the view covers exactly one stream. A query can neither show one
 * trace nor only the successful ones, so none is offered then.
 */
export function tracesOpenAsQueryHref({
  filters,
  coveredStreamIds,
}: {
  filters: SignalsFilters;
  coveredStreamIds: readonly string[];
}): string | undefined {
  if (coveredStreamIds.length !== 1) return undefined;
  if (filters.trace || filters.status === "ok") return undefined;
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

