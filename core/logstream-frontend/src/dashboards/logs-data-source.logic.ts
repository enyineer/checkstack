import {
  SEVERITY_BANDS,
  LogsQuerySchema,
  type LogsQuery,
  type LogsQueryMode,
  type LogEvent,
  type LogPattern,
  type PatternBucketPoint,
  type SeverityBand,
  type SeverityBucketPoint,
} from "@checkstack/logstream-common";
import type {
  LogEntry,
  LogLevel,
  LogsFrame,
  TimeSeries,
  TimeSeriesFrame,
} from "@checkstack/dashboards-common";

// =============================================================================
// QUERY SCHEMA
// =============================================================================

export {
  LOGS_QUERY_MODES,
  LOGS_MODE_LABELS,
  LOGS_MAX_LIMIT,
  LogsQuerySchema,
  type LogsQueryMode,
  type LogsQuery,
} from "@checkstack/logstream-common";

export function defaultLogsQuery(): LogsQuery {
  return LogsQuerySchema.parse({});
}

/** Number of patterns charted in `patterns` mode. */
export const TOP_PATTERN_COUNT = 10;

/** Attribute cap per log entry (keeps the logs panel readable). */
export const MAX_ENTRY_ATTRIBUTES = 20;

/** Max length of a pattern template used as a series name. */
const MAX_PATTERN_NAME_LENGTH = 80;

// =============================================================================
// EVENTS -> LOGS FRAME
// =============================================================================

/** Severity band -> dashboard log level (the vocabularies line up 1:1). */
export function bandToLogLevel(band: string | null | undefined): LogLevel {
  switch (band) {
    case "trace":
    case "debug":
    case "info":
    case "warn":
    case "error":
    case "fatal": {
      return band;
    }
    default: {
      return "unknown";
    }
  }
}

/** JSON-stringify without throwing (cycles, BigInt) - falls back to String(). */
function safeJson(value: unknown): string {
  try {
    const json = JSON.stringify(value, (_key, v: unknown) =>
      typeof v === "bigint" ? v.toString() : v,
    );
    return json ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Render a log body as a message line: strings pass through, nullish becomes
 * "", primitives are stringified, structured bodies become compact JSON.
 */
export function stringifyBody(body: unknown): string {
  if (body === null || body === undefined) return "";
  if (typeof body === "string") return body;
  if (
    typeof body === "number" ||
    typeof body === "boolean" ||
    typeof body === "bigint"
  ) {
    return String(body);
  }
  return safeJson(body);
}

function attributeValueToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "bigint"
  ) {
    return String(value);
  }
  return safeJson(value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !(value instanceof Date)
  );
}

/**
 * Flatten (possibly nested) attributes into `dot.path -> string`, capped at
 * `max` entries. Arrays are JSON-encoded rather than exploded. Returns
 * `undefined` when there is nothing to show.
 */
export function flattenAttributes({
  attributes,
  max = MAX_ENTRY_ATTRIBUTES,
}: {
  attributes: Record<string, unknown> | null | undefined;
  max?: number;
}): Record<string, string> | undefined {
  if (!attributes) return undefined;
  const out: Record<string, string> = {};
  let count = 0;
  const walk = (obj: Record<string, unknown>, prefix: string): void => {
    for (const [key, value] of Object.entries(obj)) {
      if (count >= max) return;
      const path = prefix ? `${prefix}.${key}` : key;
      if (isPlainObject(value) && Object.keys(value).length > 0) {
        walk(value, path);
      } else {
        out[path] = attributeValueToString(value);
        count++;
      }
    }
  };
  walk(attributes, "");
  return count > 0 ? out : undefined;
}

/** Map one stored log event to a dashboard log entry. */
export function logEventToEntry({ event }: { event: LogEvent }): LogEntry {
  const entry: LogEntry = {
    id: event.id,
    ts: new Date(event.ts).getTime(),
    level: bandToLogLevel(event.band),
    message: stringifyBody(event.body),
  };
  const attributes = flattenAttributes({ attributes: event.attributes });
  if (attributes) entry.attributes = attributes;
  if (event.traceId) entry.traceId = event.traceId;
  return entry;
}

export function eventsToLogsFrame({ events }: { events: LogEvent[] }): LogsFrame {
  return {
    kind: "logs",
    entries: events.map((event) => logEventToEntry({ event })),
  };
}

// =============================================================================
// BUCKETS -> TIME SERIES FRAMES
// =============================================================================

/**
 * Pivot `(start, key, count)` triples into one zero-filled series per key over
 * the UNION of bucket starts seen in the response (oldest first).
 */
export function pivotBuckets({
  points,
}: {
  points: Array<{ start: number; key: string; count: number }>;
}): { starts: number[]; byKey: Map<string, Map<number, number>> } {
  const startSet = new Set<number>();
  const byKey = new Map<string, Map<number, number>>();
  for (const p of points) {
    startSet.add(p.start);
    const counts = byKey.get(p.key) ?? new Map<number, number>();
    counts.set(p.start, (counts.get(p.start) ?? 0) + p.count);
    byKey.set(p.key, counts);
  }
  const starts = [...startSet].toSorted((a, b) => a - b);
  return { starts, byKey };
}

function bandLabel(band: SeverityBand): string {
  return band.charAt(0).toUpperCase() + band.slice(1);
}

/**
 * Severity buckets -> one `count` series per band present (ordered trace ..
 * fatal), zero-filled across the union of bucket starts. A non-empty `bands`
 * restricts the output to those bands.
 */
export function severityBucketsToFrame({
  points,
  bands,
}: {
  points: SeverityBucketPoint[];
  bands: SeverityBand[];
}): TimeSeriesFrame {
  const wanted = bands.length > 0 ? new Set(bands) : null;
  const { starts, byKey } = pivotBuckets({
    points: points
      .filter((p) => !wanted || wanted.has(p.band))
      .map((p) => ({
        start: new Date(p.bucketStart).getTime(),
        key: p.band,
        count: p.count,
      })),
  });
  const series: TimeSeries[] = [];
  for (const band of SEVERITY_BANDS) {
    const counts = byKey.get(band);
    if (!counts) continue;
    series.push({
      id: band,
      name: bandLabel(band),
      unit: "count",
      points: starts.map((t) => ({ t, v: counts.get(t) ?? 0 })),
    });
  }
  return { kind: "timeseries", series };
}

function patternName({
  patternId,
  pattern,
}: {
  patternId: string;
  pattern: LogPattern | undefined;
}): string {
  const template = pattern?.template.trim();
  if (!template) return `Pattern ${patternId.slice(0, 8)}`;
  return template.length > MAX_PATTERN_NAME_LENGTH
    ? `${template.slice(0, MAX_PATTERN_NAME_LENGTH - 1)}…`
    : template;
}

/**
 * Pattern buckets -> one `count` series per top-N pattern (by total count in
 * the window, descending), zero-filled across the union of bucket starts.
 * Series are named by the pattern template (from `listPatterns`). A non-empty
 * `bands` keeps only patterns whose (known) worst band is one of them.
 */
export function patternBucketsToFrame({
  points,
  patterns,
  bands,
  top = TOP_PATTERN_COUNT,
}: {
  points: PatternBucketPoint[];
  patterns: LogPattern[];
  bands: SeverityBand[];
  top?: number;
}): TimeSeriesFrame {
  const patternById = new Map(patterns.map((p) => [p.id, p]));
  const wanted = bands.length > 0 ? new Set(bands) : null;
  const { starts, byKey } = pivotBuckets({
    points: points
      .filter((p) => {
        if (!wanted) return true;
        const pattern = patternById.get(p.patternId);
        return pattern ? wanted.has(pattern.band) : false;
      })
      .map((p) => ({
        start: new Date(p.bucketStart).getTime(),
        key: p.patternId,
        count: p.count,
      })),
  });
  const ranked = [...byKey.entries()]
    .map(([patternId, counts]) => ({
      patternId,
      counts,
      total: [...counts.values()].reduce((a, b) => a + b, 0),
    }))
    .toSorted((a, b) => b.total - a.total || a.patternId.localeCompare(b.patternId))
    .slice(0, top);
  return {
    kind: "timeseries",
    series: ranked.map(({ patternId, counts }) => ({
      id: patternId,
      name: patternName({ patternId, pattern: patternById.get(patternId) }),
      unit: "count",
      points: starts.map((t) => ({ t, v: counts.get(t) ?? 0 })),
    })),
  };
}

// =============================================================================
// SUMMARY
// =============================================================================

const MODE_SUMMARY: Record<LogsQueryMode, string> = {
  events: "log lines",
  volume: "log volume",
  patterns: "top patterns",
};

/** One-line summary, e.g. `log lines · "timeout" · error, fatal`. */
export function describeLogsQuery({
  query,
  streamName,
}: {
  query: LogsQuery;
  streamName?: string;
}): string {
  if (!query.streamId) return "No stream selected";
  const parts = [MODE_SUMMARY[query.mode]];
  if (streamName) parts.push(streamName);
  if (query.mode === "events" && query.text.trim()) {
    parts.push(`"${query.text.trim()}"`);
  }
  if (query.severityBands.length > 0) {
    parts.push(query.severityBands.join(", "));
  }
  return parts.join(" · ");
}
