import { STATUS_WORD, type StatusKind } from "@checkstack/common";
import { groupNeighbours } from "../charts/series-marks";

export interface HeartbeatBucket {
  status: StatusKind;
  /** Bucket start. Optional for per-run strips that have no time axis. */
  start?: Date;
  end?: Date;
  /** Extra text for the bucket tooltip (e.g. "3 runs, 1 failed"). */
  label?: string;
}

export interface HeartbeatAxisTick {
  /** Position along the strip, 0 (left / oldest) .. 1 (right / now). */
  at: number;
  label: string;
}

/** Default strip height in px (a `down` tick is full height). */
export const HEARTBEAT_DEFAULT_HEIGHT = 20;

/**
 * Tick height in px for one bucket. Status is encoded as HEIGHT (and shape),
 * not only hue, so the strip reads in greyscale:
 * - up: a short tick (30% of the strip, 6px at the default 20px)
 * - degraded: a mid tick (60%, 12px)
 * - down / maintenance: full height (maintenance is drawn hatched)
 * - nodata / paused: a 1px baseline dot / dash
 */
export function heartbeatTickHeight({
  status,
  height = HEARTBEAT_DEFAULT_HEIGHT,
}: {
  status: StatusKind;
  height?: number;
}): number {
  switch (status) {
    case "up": {
      return Math.max(2, Math.round(height * 0.3));
    }
    case "degraded": {
      return Math.max(3, Math.round(height * 0.6));
    }
    case "down":
    case "maintenance": {
      return height;
    }
    case "nodata":
    case "paused": {
      return 1;
    }
  }
}

/** Order the summary lists statuses in (worst first, `up` first for readability). */
const SUMMARY_ORDER: ReadonlyArray<StatusKind> = [
  "up",
  "degraded",
  "down",
  "maintenance",
  "nodata",
  "paused",
];

export type HeartbeatCounts = Record<StatusKind, number>;

export function countHeartbeat({
  buckets,
}: {
  buckets: ReadonlyArray<Pick<HeartbeatBucket, "status">>;
}): HeartbeatCounts {
  const counts: HeartbeatCounts = {
    up: 0,
    degraded: 0,
    down: 0,
    maintenance: 0,
    nodata: 0,
    paused: 0,
  };
  for (const bucket of buckets) counts[bucket.status] += 1;
  return counts;
}

/**
 * Accessible summary of a strip, e.g. "24 h: 92 up, 3 degraded, 1 down".
 * Statuses with a zero count are omitted.
 */
export function heartbeatAriaSummary({
  buckets,
  prefix,
}: {
  buckets: ReadonlyArray<Pick<HeartbeatBucket, "status">>;
  prefix?: string;
}): string {
  const counts = countHeartbeat({ buckets });
  const parts = SUMMARY_ORDER.filter((s) => counts[s] > 0).map(
    (s) => `${counts[s]} ${STATUS_WORD[s].toLowerCase()}`,
  );
  const body = parts.length === 0 ? "no data" : parts.join(", ");
  return prefix ? `${prefix}: ${body}` : body;
}

/** Worst first: the status a run of merged buckets takes. */
const MERGE_ORDER: ReadonlyArray<StatusKind> = [
  "down",
  "degraded",
  "maintenance",
  "up",
  "nodata",
  "paused",
];

/** A drawn tick: one bucket, or neighbours merged because they did not fit. */
export interface HeartbeatTick {
  bucket: HeartbeatBucket;
  /** Index in the given buckets of the bucket this tick opens (its worst one). */
  index: number;
}

/**
 * Merge neighbouring buckets down to `max` ticks. The worst status wins, so one
 * failed run among a thousand is still a full-height tick, and the label counts
 * what is inside.
 */
export function mergeHeartbeatBuckets({
  buckets,
  max,
}: {
  buckets: ReadonlyArray<HeartbeatBucket>;
  max: number;
}): HeartbeatTick[] {
  return groupNeighbours({ items: buckets, max }).flatMap(({ from, items }) => {
    const first = items[0];
    if (first === undefined) return [];
    if (items.length === 1) return [{ bucket: first, index: from }];
    const status =
      MERGE_ORDER.find((kind) => items.some((item) => item.status === kind)) ??
      first.status;
    return [
      {
        index: from + items.findIndex((item) => item.status === status),
        bucket: {
          status,
          start: first.start,
          end: items.at(-1)?.end,
          label: heartbeatAriaSummary({ buckets: items }),
        },
      },
    ];
  });
}

/** Span label: "45 min", "24 h", "7 d". */
export function formatSpan({ ms }: { ms: number }): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${Math.max(1, minutes)} min`;
  const hours = Math.round(ms / 3_600_000);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(ms / 86_400_000)} d`;
}

/** The automatic axis: "24 h ago" under the oldest edge, "now" under the newest. */
export function autoHeartbeatAxis({
  buckets,
}: {
  buckets: ReadonlyArray<Pick<HeartbeatBucket, "start" | "end">>;
}): HeartbeatAxisTick[] {
  const start = buckets[0]?.start;
  const end = buckets.at(-1)?.end;
  if (!start || !end) return [];
  const span = end.getTime() - start.getTime();
  return [
    { at: 0, label: `${formatSpan({ ms: span })} ago` },
    { at: 1, label: "now" },
  ];
}

/** Tooltip text for one bucket: "Degraded · 14:00-15:00 · 3 runs, 1 failed". */
export function heartbeatBucketTitle({
  bucket,
  formatTime,
}: {
  bucket: HeartbeatBucket;
  formatTime: (d: Date) => string;
}): string {
  const range =
    bucket.start && bucket.end
      ? `${formatTime(bucket.start)}-${formatTime(bucket.end)}`
      : undefined;
  return [STATUS_WORD[bucket.status], range, bucket.label]
    .filter(Boolean)
    .join(" · ");
}
