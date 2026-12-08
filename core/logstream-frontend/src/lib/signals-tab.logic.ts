import {
  SEVERITY_BANDS,
  type LogPattern,
  type SeverityBand,
} from "@checkstack/logstream-common";
import { buildExploreQueryHref } from "@checkstack/dashboards-common";
import type {
  SignalsFilters,
  StreamScopeInput,
} from "@checkstack/telemetry-common";

/**
 * Pure helpers of the Signals explorer's Logs tab: turning the URL filters into
 * the multi-stream read inputs, and the current view into an ad-hoc query.
 */

/** Filter keys the Logs tab honours. */
export const LOGS_SIGNALS_FILTERS = [
  "system",
  "stream",
  "level",
  "q",
  "pattern",
  "trace",
] as const;

/** The stream scope of every multi-stream read (explicit streams win). */
export function toStreamScope({
  filters,
}: {
  filters: Pick<SignalsFilters, "system" | "stream">;
}): StreamScopeInput {
  const scope: StreamScopeInput = {};
  if (filters.stream.length > 0) scope.streamIds = filters.stream;
  if (filters.system.length > 0) scope.systemIds = filters.system;
  return scope;
}

/** `level` filter values that are real severity bands (unknown ones dropped). */
export function toSeverityBands({
  levels,
}: {
  levels: readonly string[];
}): SeverityBand[] {
  return SEVERITY_BANDS.filter((band) => levels.includes(band));
}

/** Input of `searchEventsAcrossStreams` for the current filters and window. */
export function toLogSearchInput({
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
  const bands = toSeverityBands({ levels: filters.level });
  return {
    ...toStreamScope({ filters }),
    from: new Date(from),
    to: new Date(to),
    limit,
    ...(filters.q ? { text: filters.q } : {}),
    ...(bands.length > 0 ? { severityBands: bands } : {}),
    ...(filters.pattern ? { patternId: filters.pattern } : {}),
    ...(filters.trace ? { traceId: filters.trace } : {}),
  };
}

/** Patterns table rows: the top patterns, with their share of the total. */
export function topPatternRows({
  patterns,
  limit,
}: {
  patterns: readonly LogPattern[];
  limit: number;
}): { pattern: LogPattern; share: number }[] {
  const top = patterns.slice(0, limit);
  const total = top.reduce((sum, pattern) => sum + pattern.totalCount, 0);
  return top.map((pattern) => ({
    pattern,
    share: total === 0 ? 0 : pattern.totalCount / total,
  }));
}

/**
 * "Open as query" for the Logs tab: a `logstream.logs` query of ONE stream (a
 * dashboard query reads one stream), so only offered when the view covers
 * exactly one stream. With one system filter the query is pre-bound to it.
 */
export function logsOpenAsQueryHref({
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
    dataSourceId: "logstream.logs",
    query: {
      streamId,
      mode: filters.q || filters.trace ? "events" : "volume",
      text: filters.q ?? "",
      severityBands: toSeverityBands({ levels: filters.level }),
      limit: 100,
    },
    ...(filters.system.length === 1 ? { systemId: filters.system[0] } : {}),
  });
}
