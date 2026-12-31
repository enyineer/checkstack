import {
  SEVERITY_BANDS,
  type LogPattern,
  type SeverityBand,
} from "@checkstack/logstream-common";
import { buildExploreQueryHref } from "@checkstack/dashboards-common";
import {
  buildSignalsStreamScope,
  type SignalsFilters,
  type StreamScopeInput,
} from "@checkstack/telemetry-common";

/**
 * Pure helpers of the Signals explorer's Logs tab: turning the URL filters into
 * the multi-stream read inputs, and the current view into an ad-hoc query.
 */

/** Filter keys the Logs tab honors. */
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
  environmentId,
}: {
  filters: Pick<SignalsFilters, "system" | "stream">;
  environmentId?: string | undefined;
}): StreamScopeInput {
  return buildSignalsStreamScope({ filters, environmentId });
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
  const bands = toSeverityBands({ levels: filters.level });
  return {
    ...toStreamScope({ filters, environmentId }),
    from: new Date(from),
    to: new Date(to),
    limit,
    ...(filters.q ? { text: filters.q } : {}),
    ...(bands.length > 0 ? { severityBands: bands } : {}),
    ...(filters.pattern ? { patternId: filters.pattern } : {}),
    ...(filters.trace ? { traceId: filters.trace } : {}),
  };
}

/**
 * The volume points of the levels the user filters by (all without a level
 * filter). The counts read is per level, so this needs no second read.
 */
export function volumePointsOfLevels<Point extends { band: SeverityBand }>({
  points,
  levels,
}: {
  points: readonly Point[];
  levels: readonly string[];
}): Point[] {
  const bands = toSeverityBands({ levels });
  if (bands.length === 0) return [...points];
  return points.filter((point) => bands.includes(point.band));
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
 * A query cannot filter by pattern or trace, so none is offered then: it would
 * show other lines than the view.
 */
export function logsOpenAsQueryHref({
  filters,
  coveredStreamIds,
}: {
  filters: SignalsFilters;
  coveredStreamIds: readonly string[];
}): string | undefined {
  if (coveredStreamIds.length !== 1) return undefined;
  if (filters.pattern || filters.trace) return undefined;
  const [streamId] = coveredStreamIds;
  if (!streamId) return undefined;
  return buildExploreQueryHref({
    dataSourceId: "logstream.logs",
    query: {
      streamId,
      mode: filters.q ? "events" : "volume",
      text: filters.q ?? "",
      severityBands: toSeverityBands({ levels: filters.level }),
      limit: 100,
    },
    ...(filters.system.length === 1 ? { systemId: filters.system[0] } : {}),
  });
}

/** Padding applied around a sample line when looking up its trace's lines. */
export const LINKED_TRACE_PAD_MS = 5 * 60 * 1000;

/**
 * The line a "Linked to the selected pattern" panel follows into a trace: the
 * newest already-loaded line of the pattern that carries a trace id. Uses the
 * lines the tab has loaded, so it costs no extra read.
 */
export function pickSampleTraceLine({
  events,
  patternId,
}: {
  events: ReadonlyArray<{
    patternId: string | null;
    traceId: string | null;
    ts: Date;
  }>;
  patternId: string;
}): { traceId: string; ts: Date } | undefined {
  let best: { traceId: string; ts: Date } | undefined;
  for (const event of events) {
    if (event.patternId !== patternId || !event.traceId) continue;
    if (best === undefined || event.ts.getTime() > best.ts.getTime()) {
      best = { traceId: event.traceId, ts: event.ts };
    }
  }
  return best;
}

/** Time window for the log lookup of one sample line's trace. */
export function linkedTraceWindow({ ts }: { ts: Date }): { from: Date; to: Date } {
  return {
    from: new Date(ts.getTime() - LINKED_TRACE_PAD_MS),
    to: new Date(ts.getTime() + LINKED_TRACE_PAD_MS),
  };
}

/**
 * Systems a pattern is linked to, as `{ id, name }` rows: the linked ids of its
 * stream resolved against the (lazily loaded) system list. Ids without a name
 * yet keep their id as the label so the panel never shows an empty row.
 */
export function linkedSystemRows({
  systemIds,
  systems,
  limit,
}: {
  systemIds: readonly string[];
  systems: ReadonlyArray<{ id: string; name: string }> | undefined;
  limit: number;
}): { id: string; name: string }[] {
  const names = new Map((systems ?? []).map((system) => [system.id, system.name]));
  return systemIds
    .slice(0, limit)
    .map((id) => ({ id, name: names.get(id) ?? id }));
}
