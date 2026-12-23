import { countLabel } from "@checkstack/common";
import type {
  TimeSeries,
  TimeSeriesFrame,
} from "@checkstack/dashboards-common";
import type {
  LogsQuery,
  LogsQueryMode,
} from "./dashboard-data-source";
import type { PatternBucketPoint, SeverityBucketPoint } from "./schemas";
import { SEVERITY_BANDS, type SeverityBand } from "./severity";

/**
 * Pure frame mapping of the `logstream.logs` dashboard data source. The
 * signed-in panel and the wall-screen snapshot reader share it, so a wall
 * panel draws the same series a signed-in one does.
 *
 * Wall screens are anonymous: they NEVER receive log lines, attributes, trace
 * ids or pattern text. {@link buildLogsWallSummary} is the one place that
 * decides what a log panel becomes there, and it only emits counts.
 */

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

/** Patterns a wall summary ranks (series are numbered, never named by text). */
export const WALL_TOP_PATTERN_COUNT = 5;

/**
 * Pattern buckets -> one `count` series per top-N pattern (by total count in
 * the window), named `Pattern 1..N` by rank. The pattern TEMPLATE is a masked
 * log line, so a wall summary never carries it.
 */
export function patternVolumeSummaryFrame({
  points,
  top = WALL_TOP_PATTERN_COUNT,
}: {
  points: PatternBucketPoint[];
  top?: number;
}): TimeSeriesFrame {
  const { starts, byKey } = pivotBuckets({
    points: points.map((p) => ({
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
    .toSorted((a, b) => b.total - a.total || a.patternId.localeCompare(b.patternId));
  const shown = ranked.slice(0, top);
  return {
    kind: "timeseries",
    ...(shown.length < ranked.length
      ? { notice: `${shown.length} of ${countLabel({ count: ranked.length, singular: "pattern" })} shown.` }
      : {}),
    series: shown.map(({ counts }, index) => ({
      id: `pattern-${index + 1}`,
      name: `Pattern ${index + 1}`,
      unit: "count",
      points: starts.map((t) => ({ t, v: counts.get(t) ?? 0 })),
    })),
  };
}

/** What a log panel is on a wall screen. */
export interface LogsWallSummary {
  frames: TimeSeriesFrame[];
  /** The label the tile shows, saying this is a summary (absent when faithful). */
  summary?: string;
}

/** The label of each mode's wall form. */
const WALL_SUMMARY_LABELS: Record<LogsQueryMode, string | undefined> = {
  volume: undefined,
  events:
    "Summary: log volume by severity. Log lines are not shown on wall screens.",
  patterns:
    "Summary: volume of the busiest patterns, ranked. Pattern text is not shown on wall screens.",
};

/**
 * PURE: the wall form of a log panel. `volume` is already a count series, so
 * it is served as is; `events` (a raw log table) becomes the volume by
 * severity; `patterns` becomes the ranked pattern volumes without their text.
 * The text filter of an `events` query cannot narrow a count, so the summary
 * is the severity volume of the whole stream (the label says so).
 */
export function buildLogsWallSummary({
  query,
  severityPoints,
  patternPoints,
}: {
  query: Pick<LogsQuery, "mode" | "severityBands">;
  /** Severity buckets: needed for `volume` and `events`. */
  severityPoints: SeverityBucketPoint[];
  /** Pattern buckets: needed for `patterns`. */
  patternPoints: PatternBucketPoint[];
}): LogsWallSummary {
  const summary = WALL_SUMMARY_LABELS[query.mode];
  const frame =
    query.mode === "patterns"
      ? patternVolumeSummaryFrame({ points: patternPoints })
      : severityBucketsToFrame({
          points: severityPoints,
          bands: query.severityBands,
        });
  return { frames: [frame], ...(summary ? { summary } : {}) };
}
