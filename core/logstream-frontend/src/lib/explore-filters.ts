import {
  SEVERITY_BANDS,
  type EventCursor,
  type LogEvent,
  type SearchEvents,
  type SeverityBand,
} from "@checkstack/logstream-common";

/**
 * Explorer filter state and keyset-pagination helpers. Kept pure and
 * unit-tested: the filter -> query-input mapping and the "load older" cursor
 * merge are the parts most likely to regress, and they must not depend on React.
 */
export interface ExploreFilters {
  /** Free-text substring on the body (debounced before it reaches the query). */
  text: string;
  /** Selected severity bands; empty = all bands. */
  severityBands: SeverityBand[];
  /** Restrict to a single Drain pattern, or null for all. */
  patternId: string | null;
  /**
   * Exact trace-id match (empty = none). Kept as a raw string like `text` so the
   * toolbar input and the `?traceId=` deep link share one code path; trimmed and
   * omitted when blank before it reaches the query.
   */
  traceId: string;
}

/** Toggle a band in the selection, preserving canonical band order. */
export function toggleBand(
  bands: SeverityBand[],
  band: SeverityBand,
): SeverityBand[] {
  const has = bands.includes(band);
  const next = has ? bands.filter((b) => b !== band) : [...bands, band];
  return SEVERITY_BANDS.filter((b) => next.includes(b));
}

/** True when any filter narrows the result set (drives a "clear" affordance). */
export function hasActiveFilters(filters: ExploreFilters): boolean {
  return (
    filters.text.trim().length > 0 ||
    filters.severityBands.length > 0 ||
    filters.patternId !== null ||
    filters.traceId.trim().length > 0
  );
}

export interface ToSearchInput {
  streamId: string;
  filters: ExploreFilters;
  /** The range of the top bar: a search never reads the whole history. */
  range: { start: Date; end: Date };
  cursor?: EventCursor;
  limit?: number;
}

/**
 * Build the `searchEvents` query input from the current filters. Omits empty
 * facets entirely so the backend applies no needless predicates, and only
 * forwards a trimmed non-empty text.
 */
export function toSearchInput({
  streamId,
  filters,
  range,
  cursor,
  limit,
}: ToSearchInput): SearchEvents {
  const text = filters.text.trim();
  const traceId = filters.traceId.trim();
  return {
    streamId,
    ...(text.length > 0 ? { text } : {}),
    ...(filters.severityBands.length > 0
      ? { severityBands: filters.severityBands }
      : {}),
    ...(filters.patternId === null ? {} : { patternId: filters.patternId }),
    ...(traceId.length > 0 ? { traceId } : {}),
    from: range.start,
    to: range.end,
    ...(cursor ? { cursor } : {}),
    limit: limit ?? 100,
  };
}

/**
 * Merge an older page onto the currently displayed events. `current` is the
 * newest-first list already shown; `incoming` is the next (older) page. The
 * result stays newest-first and de-duplicates by id, so a live refresh of the
 * newest page overlapping an accumulated older page never doubles a row.
 */
export function mergeOlderEvents({
  current,
  incoming,
}: {
  current: LogEvent[];
  incoming: LogEvent[];
}): LogEvent[] {
  const seen = new Set(current.map((e) => e.id));
  const merged = [...current];
  for (const event of incoming) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    merged.push(event);
  }
  return merged;
}
