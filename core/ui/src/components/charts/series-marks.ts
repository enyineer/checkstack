/**
 * What gets drawn for a series, whatever its rhythm: where its line breaks,
 * which points need a dot, and how many bars fit. Shared by every chart, so a
 * lone point, a slow metric and a thousand buckets look right everywhere.
 *
 * Pure and framework-free (see `series-marks.test.ts`).
 */
import type { SeriesPoint } from "./chart-math";

/** A line breaks where a gap is longer than this many usual distances. */
export const GAP_FACTOR = 3;

/** Radius in px of the dot drawn for a point without neighbours. */
export const POINT_MARK_RADIUS = 3;

/** The least room one bar needs, gap included, in px. */
export const MIN_BAR_SLOT_PX = 3;

function isReal(point: SeriesPoint): point is SeriesPoint & { y: number } {
  return point.y !== null && Number.isFinite(point.y);
}

/**
 * The usual distance between two values of a series in ms: the median distance
 * of neighbouring real points. A metric that reports every five minutes has a
 * usual distance of five minutes however fine the grid it is stored on.
 * Undefined with fewer than two values.
 */
export function usualGap({
  points,
}: {
  points: ReadonlyArray<SeriesPoint>;
}): number | undefined {
  const gaps: number[] = [];
  let previous: number | undefined;
  for (const point of points) {
    if (!isReal(point)) continue;
    if (previous !== undefined && point.x > previous) gaps.push(point.x - previous);
    previous = point.x;
  }
  if (gaps.length === 0) return undefined;
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor((gaps.length - 1) / 2)];
}

/**
 * The points a line is drawn through: the real values, with a null only where
 * the series was silent for more than {@link GAP_FACTOR} usual distances. Empty
 * grid slots between two on-time values are not gaps.
 */
export function breakAtGaps({
  points,
}: {
  points: ReadonlyArray<SeriesPoint>;
}): SeriesPoint[] {
  const usual = usualGap({ points });
  const out: SeriesPoint[] = [];
  let previous: SeriesPoint | undefined;
  for (const point of points) {
    if (!isReal(point)) continue;
    if (
      previous !== undefined &&
      usual !== undefined &&
      point.x - previous.x > usual * GAP_FACTOR
    ) {
      out.push({ x: (previous.x + point.x) / 2, y: null });
    }
    out.push(point);
    previous = point;
  }
  return out;
}

/**
 * The value of a gap-broken series (see {@link breakAtGaps}) at any `x`: on a
 * straight line between its two neighbours, null inside a gap and outside the
 * series. `xs` must ascend; one value is returned per x.
 */
export function valuesAtXs({
  broken,
  xs,
}: {
  broken: ReadonlyArray<SeriesPoint>;
  xs: ReadonlyArray<number>;
}): Array<number | null> {
  let right = 0;
  return xs.map((x) => {
    while (right < broken.length && broken[right].x < x) right += 1;
    const next = broken[right];
    if (next === undefined) return null;
    if (next.x === x) return next.y;
    const before = broken[right - 1];
    if (before === undefined || before.y === null || next.y === null) return null;
    const share = (x - before.x) / (next.x - before.x);
    return before.y + (next.y - before.y) * share;
  });
}

/**
 * The reading of a series to show at a hovered `x`: the one at `x`, else the
 * nearest one that is at most a usual distance away. So a five-minute metric is
 * still listed while the pointer is on a one-minute one.
 */
export function readingNear({
  points,
  x,
  within,
}: {
  points: ReadonlyArray<SeriesPoint>;
  x: number;
  within: number;
}): number | undefined {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].x < x) lo = mid + 1;
    else hi = mid;
  }
  let best: { distance: number; y: number } | undefined;
  const consider = (point: SeriesPoint): boolean => {
    const distance = Math.abs(point.x - x);
    if (distance > within) return true;
    if (!isReal(point)) return false;
    if (best === undefined || distance < best.distance) best = { distance, y: point.y };
    return true;
  };
  for (let i = lo; i < points.length && !consider(points[i]); i += 1);
  for (let i = lo - 1; i >= 0 && !consider(points[i]); i -= 1);
  return best?.y;
}

/**
 * Points without a neighbour on either side: a line has nothing to draw there,
 * so each gets a dot. The one place that decides which points are lone.
 *
 * @public A chart you draw yourself keeps a single sample visible.
 */
export function pointMarks<P extends { cx: number }>({
  projected,
}: {
  projected: ReadonlyArray<P | null>;
}): P[] {
  return projected.filter((point, i): point is P => {
    if (point === null) return false;
    return (projected[i - 1] ?? null) === null && (projected[i + 1] ?? null) === null;
  });
}

/** How many bars `width` px can show, each at least {@link MIN_BAR_SLOT_PX}. */
export function barBudget({ width }: { width: number }): number {
  return Math.max(1, Math.floor(width / MIN_BAR_SLOT_PX));
}

/** Where bar number `i` sits, in real px. */
export interface BarSlots {
  /** Left edge of slot `i`. */
  xOf: (i: number) => number;
  /** Width of a slot, gap included. */
  slot: number;
  /** Width of the bar itself, always above zero. */
  bar: number;
  /** Offset of the bar inside its slot. */
  inset: number;
}

/**
 * Lay `count` bars over `width` px. Bars get a 1px gap and are never wider than
 * `maxBarPx`, so three buckets read as bars and not as walls.
 */
export function barSlots({
  count,
  width,
  gap = 1,
  maxBarPx,
}: {
  count: number;
  width: number;
  gap?: number;
  maxBarPx: number;
}): BarSlots {
  const slot = width / Math.max(1, count);
  const bar = Math.max(1, Math.min(maxBarPx, slot - gap));
  return { xOf: (i) => i * slot, slot, bar, inset: Math.max(0, (slot - bar) / 2) };
}

/** Split `items` into at most `max` runs of neighbours, sizes as even as possible. */
export function groupNeighbours<T>({
  items,
  max,
}: {
  items: ReadonlyArray<T>;
  max: number;
}): Array<{ from: number; items: T[] }> {
  const groups = Math.min(items.length, Math.max(1, Math.floor(max)));
  return Array.from({ length: groups }, (_, g) => {
    const from = Math.floor((g * items.length) / groups);
    const to = Math.floor(((g + 1) * items.length) / groups);
    return { from, items: items.slice(from, to) };
  });
}
