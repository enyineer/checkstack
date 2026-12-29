import {
  collectSeries,
  isAdditive,
  reduceSeries,
  type DataFrame,
  type TimeSeries,
} from "@checkstack/dashboards-common";

export type ChartRow = { t: number } & Record<string, number | null>;

/** The series of a panel's frames, each with an id of its own. */
export function panelSeries({ frames }: { frames: DataFrame[] }): TimeSeries[] {
  return uniqueSeriesIds({ series: collectSeries({ frames }) });
}

/**
 * Make series ids unique across frames (two queries may both emit `latency`),
 * keeping the first id unchanged.
 */
export function uniqueSeriesIds({
  series,
}: {
  series: TimeSeries[];
}): TimeSeries[] {
  const seen = new Map<string, number>();
  return series.map((s) => {
    const count = seen.get(s.id) ?? 0;
    seen.set(s.id, count + 1);
    return count === 0 ? s : { ...s, id: `${s.id}#${count}` };
  });
}

const MINUTE = 60_000;
/** Bar widths a reader recognizes ("5 min", "1 h", ...). */
const NICE_INTERVALS_MS = [
  MINUTE,
  2 * MINUTE,
  5 * MINUTE,
  10 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  60 * MINUTE,
  2 * 60 * MINUTE,
  3 * 60 * MINUTE,
  6 * 60 * MINUTE,
  12 * 60 * MINUTE,
  24 * 60 * MINUTE,
  2 * 24 * 60 * MINUTE,
  7 * 24 * 60 * MINUTE,
];

/** The smallest nice interval that splits `spanMs` into at most `maxBuckets`. */
export function niceBucketMs({
  spanMs,
  maxBuckets,
}: {
  spanMs: number;
  maxBuckets: number;
}): number {
  const target = spanMs / Math.max(1, maxBuckets);
  const week = 7 * 24 * 60 * MINUTE;
  return (
    NICE_INTERVALS_MS.find((ms) => ms >= target) ??
    Math.ceil(target / week) * week
  );
}

/** True when every drawn value is a whole number. */
export function allIntegers({
  series,
}: {
  series: ReadonlyArray<{ points: readonly PlotPoint[] }>;
}): boolean {
  return series.every((s) =>
    s.points.every((p) => p.y === null || Number.isInteger(p.y)),
  );
}

/** A value without the last digits a mean times its size leaves behind. */
const withoutFloatNoise = (value: number): number => Math.round(value * 1e6) / 1e6;

/**
 * Re-sample series into evenly spaced, aligned time buckets so a bar chart
 * shows one readable bar per bucket instead of a hairline per raw point.
 *
 * Additive series are summed, so "failures per 10 min" stays a true total;
 * measurements (a rate, a latency) are averaged. Every bucket in the range is
 * present, and a merged point counts for all the points it stands for: an empty
 * bucket is 0 for additive series (nothing happened) and null for
 * measurements (no data). Rows are keyed by bucket center (`t`).
 */
export function bucketSeries({
  series,
  from,
  to,
  bucketMs,
}: {
  series: TimeSeries[];
  from: number;
  to: number;
  bucketMs: number;
}): ChartRow[] {
  const first = Math.floor(from / bucketMs) * bucketMs;
  const count = Math.max(1, Math.ceil((to - first) / bucketMs));
  const rows: ChartRow[] = Array.from({ length: count }, (_, i) => ({
    t: first + i * bucketMs + bucketMs / 2,
  }));
  for (const s of series) {
    const additive = isAdditive({ series: s });
    const size = s.merged?.size ?? 1;
    const sum = Array.from({ length: count }, () => 0);
    const n = Array.from({ length: count }, () => 0);
    for (const p of s.points) {
      if (p.v === null || !Number.isFinite(p.v)) continue;
      const i = Math.floor((p.t - first) / bucketMs);
      if (i < 0 || i >= count) continue;
      sum[i] += additive && size > 1 ? withoutFloatNoise(p.v * size) : p.v;
      n[i] += 1;
    }
    for (const [i, row] of rows.entries()) {
      row[s.id] = additive ? sum[i] : n[i] === 0 ? null : sum[i] / n[i];
    }
  }
  return rows;
}

export interface LegendSummary {
  columns: [string, string, string];
  values: Map<string, [number | null, number | null, number | null]>;
}

/**
 * The legend's value columns, matched to what the chart draws. Bars of
 * additive series read as Total / Peak / Last per bucket, so the
 * legend agrees with the bar heights; everything else reads Mean / Max / Last
 * over the raw points.
 */
export function legendSummary({
  series,
  bucketMs,
  from,
  to,
}: {
  series: TimeSeries[];
  bucketMs: number | undefined;
  from: number;
  to: number;
}): LegendSummary {
  const values: LegendSummary["values"] = new Map();
  if (bucketMs !== undefined && series.every((s) => isAdditive({ series: s }))) {
    const rows = bucketSeries({ series, from, to, bucketMs });
    for (const s of series) {
      const column = rows.map((r) => r[s.id] ?? 0);
      values.set(s.id, [
        column.reduce((a, b) => a + b, 0),
        Math.max(0, ...column),
        column.at(-1) ?? null,
      ]);
    }
    return { columns: ["Total", "Peak", "Last"], values };
  }
  for (const s of series) {
    values.set(s.id, [
      reduceSeries({ series: s, reducer: "mean" }),
      reduceSeries({ series: s, reducer: "max" }),
      reduceSeries({ series: s, reducer: "last" }),
    ]);
  }
  return { columns: ["Mean", "Max", "Last"], values };
}

/** A point in the shared chart kit's shape (`x` ms epoch, `y` value or null). */
export interface PlotPoint {
  x: number;
  y: number | null;
}

/** A series' raw points in the chart kit's shape. */
export function toPlotPoints({ series }: { series: TimeSeries }): PlotPoint[] {
  return series.points.map((p) => ({ x: p.t, y: p.v }));
}

/** The bucketed value column of one series, in the chart kit's shape. */
export function rowsToPlotPoints({
  rows,
  id,
}: {
  rows: ChartRow[];
  id: string;
}): PlotPoint[] {
  return rows.map((row) => ({ x: row.t, y: row[id] ?? null }));
}
