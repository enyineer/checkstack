/**
 * Pure helpers behind `MultiSeriesChart`: decimation of huge series, series
 * stacking, SVG path building (one `d` per series, never one element per
 * point), hover lookups and the legend's show/hide rules.
 */
import type { SeriesPoint } from "./chart-math";
import { breakAtGaps, valuesAtXs } from "./series-marks";

/** A pixel-space point of a polyline. */
export interface PixelPoint {
  cx: number;
  cy: number;
}

/** A pixel-space point of a filled band (area or stacked area). */
export interface BandPoint {
  cx: number;
  /** Pixel y of the band's lower edge. */
  lower: number;
  /** Pixel y of the band's upper edge. */
  upper: number;
}

function r(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Decimate a series that has far more points than the plot has pixels.
 *
 * Per pixel column it keeps the first, minimum, maximum and last point (M4),
 * in time order, so spikes and dips survive and the drawn line is visually
 * identical to the full one. A gap (null) inside a column is kept so gaps are
 * never bridged. A series that is already small is returned as is.
 */
export function downsampleM4({
  points,
  columns,
}: {
  points: ReadonlyArray<SeriesPoint>;
  columns: number;
}): ReadonlyArray<SeriesPoint> {
  const cols = Math.max(1, Math.floor(columns));
  if (points.length <= cols * 4) return points;
  const first = points[0].x;
  const span = (points.at(-1)?.x ?? first) - first;
  if (span <= 0) return points;

  const out: SeriesPoint[] = [];
  let column = -1;
  let picked: SeriesPoint[] = [];
  const flush = () => {
    if (picked.length === 0) return;
    // Unique by reference, time order (the input is time ordered).
    const unique = [...new Set(picked)].toSorted((a, b) => a.x - b.x);
    out.push(...unique);
    picked = [];
  };
  let min: SeriesPoint | null = null;
  let max: SeriesPoint | null = null;
  let head: SeriesPoint | null = null;
  let tail: SeriesPoint | null = null;
  const collect = () => {
    for (const p of [head, min, max, tail]) if (p !== null) picked.push(p);
    min = null;
    max = null;
    head = null;
    tail = null;
    flush();
  };
  for (const p of points) {
    const c = Math.min(cols - 1, Math.floor(((p.x - first) / span) * cols));
    if (c !== column) {
      collect();
      column = c;
    }
    if (p.y === null || !Number.isFinite(p.y)) {
      // Keep the gap marker where it is: it splits the line there.
      picked.push(p);
      continue;
    }
    head ??= p;
    tail = p;
    if (min === null || p.y < (min as SeriesPoint).y!) min = p;
    if (max === null || p.y > (max as SeriesPoint).y!) max = p;
  }
  collect();
  return out;
}

/** A series stacked on the shared x grid: one slot per x, null = no value. */
export interface StackedSlot {
  x: number;
  /** Cumulative value below this series. */
  y0: number;
  /** Cumulative value including this series. */
  y1: number;
}

/** The sorted union of every series' x values. */
export function unionXs({
  series,
}: {
  series: ReadonlyArray<{ points: ReadonlyArray<SeriesPoint> }>;
}): number[] {
  const set = new Set<number>();
  for (const s of series) for (const p of s.points) set.add(p.x);
  return [...set].toSorted((a, b) => a - b);
}

/**
 * Where the pointer is inside an element, in the element's own layout pixels.
 * The pointer and the rect are in screen pixels, which a CSS zoom or scale of
 * a parent (a wall screen) stretches, but a chart is drawn in layout pixels.
 */
export function layoutPointerX({
  clientX,
  rect,
  layoutWidth,
}: {
  clientX: number;
  rect: { left: number; width: number };
  /** `offsetWidth`; 0 where there is no layout (tests). */
  layoutWidth: number;
}): number {
  const onScreen = clientX - rect.left;
  return layoutWidth > 0 && rect.width > 0 ? onScreen * (layoutWidth / rect.width) : onScreen;
}

/** Index of the entry of ascending `sorted` nearest to `value` (-1 if empty). */
export function nearestSortedIndex({
  sorted,
  value,
}: {
  sorted: ReadonlyArray<number>;
  value: number;
}): number {
  if (sorted.length === 0) return -1;
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && value - sorted[lo - 1] <= sorted[lo] - value) return lo - 1;
  return lo;
}

/**
 * The series' value at exactly `x` (binary search over its time-ordered
 * points): a number, null for a recorded gap, undefined when the series has no
 * point at `x`.
 */
export function valueAt({
  points,
  x,
}: {
  points: ReadonlyArray<SeriesPoint>;
  x: number;
}): number | null | undefined {
  let lo = 0;
  let hi = points.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const px = points[mid].x;
    if (px === x) {
      const y = points[mid].y;
      return y === null || !Number.isFinite(y) ? null : y;
    }
    if (px < x) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
}

/**
 * Stack series on top of each other over the union of their x values. Between
 * two on-time values a series is read off its own line, so a five-minute metric
 * stacks with a one-minute one without holes; inside a real gap (and outside
 * the series) it adds nothing and gets a null slot. With `interpolate: false`
 * (bars: every x is a bucket) only values at exactly x count.
 */
export function stackSeries({
  series,
  xs,
  interpolate = true,
}: {
  series: ReadonlyArray<{ id: string; points: ReadonlyArray<SeriesPoint> }>;
  xs: ReadonlyArray<number>;
  interpolate?: boolean;
}): Map<string, Array<StackedSlot | null>> {
  const totals = Array.from({ length: xs.length }, () => 0);
  const out = new Map<string, Array<StackedSlot | null>>();
  for (const s of series) {
    const values = interpolate
      ? valuesAtXs({ broken: breakAtGaps({ points: s.points }), xs })
      : xs.map((x) => valueAt({ points: s.points, x }) ?? null);
    out.set(
      s.id,
      values.map((value, i) => {
        if (value === null) return null;
        const y0 = totals[i];
        totals[i] = y0 + value;
        return { x: xs[i], y0, y1: totals[i] };
      }),
    );
  }
  return out;
}

/**
 * A single SVG path `d` for a polyline, one sub-path per contiguous run. A
 * run of one point draws nothing here: `pointMarks` gives it a dot.
 */
export function linePath({
  projected,
}: {
  projected: ReadonlyArray<PixelPoint | null>;
}): string {
  const parts: string[] = [];
  let run: PixelPoint[] = [];
  const flush = () => {
    const [head, ...rest] = run;
    if (head !== undefined && rest.length > 0) {
      parts.push(
        `M${r(head.cx)},${r(head.cy)}${rest.map((p) => `L${r(p.cx)},${r(p.cy)}`).join("")}`,
      );
    }
    run = [];
  };
  for (const p of projected) {
    if (p === null) flush();
    else run.push(p);
  }
  flush();
  return parts.join("");
}

/**
 * One SVG path `d` filling the bands between each point's lower and upper
 * edge, one closed sub-path per contiguous run.
 */
export function bandPath({
  projected,
}: {
  projected: ReadonlyArray<BandPoint | null>;
}): string {
  const parts: string[] = [];
  let run: BandPoint[] = [];
  const flush = () => {
    if (run.length > 1) {
      const top = run.map((p) => `L${r(p.cx)},${r(p.upper)}`).join("");
      const bottom = run
        .toReversed()
        .map((p) => `L${r(p.cx)},${r(p.lower)}`)
        .join("");
      parts.push(`M${r(run[0].cx)},${r(run[0].upper)}${top}${bottom}Z`);
    }
    run = [];
  };
  for (const p of projected) {
    if (p === null) flush();
    else run.push(p);
  }
  flush();
  return parts.join("");
}

/** One bar: a center x, a width and the pixel y of its top and bottom. */
export interface PixelBar {
  cx: number;
  width: number;
  /** Pixel y of the bar's value end. */
  top: number;
  /** Pixel y of the bar's base. */
  bottom: number;
}

/**
 * One SVG path `d` drawing every bar of a series as a rectangle. A bar with a
 * value is at least 1px high: a small count is not the same as none.
 */
export function barsPath({ bars }: { bars: ReadonlyArray<PixelBar> }): string {
  return bars
    .filter((b) => b.bottom !== b.top && b.width > 0)
    .map((b) => {
      const x = r(b.cx - b.width / 2);
      const height = Math.max(1, Math.abs(b.bottom - b.top));
      const top = b.top < b.bottom ? b.bottom - height : b.bottom;
      return `M${x},${r(top)}h${r(b.width)}v${r(height)}h${r(-b.width)}Z`;
    })
    .join("");
}

/**
 * The hidden set after activating a legend entry. Plain activation isolates
 * the series (activating the only visible one shows all again); `toggle`
 * flips just that series. Hiding the last visible series shows all instead,
 * so the chart is never left empty by accident.
 */
export function nextHiddenSet({
  hidden,
  allIds,
  id,
  isolate,
}: {
  hidden: ReadonlySet<string>;
  allIds: ReadonlyArray<string>;
  id: string;
  isolate: boolean;
}): Set<string> {
  if (isolate) {
    const onlyThis = hidden.size === allIds.length - 1 && !hidden.has(id);
    return onlyThis
      ? new Set()
      : new Set(allIds.filter((other) => other !== id));
  }
  const next = new Set(hidden);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next.size >= allIds.length ? new Set() : next;
}
