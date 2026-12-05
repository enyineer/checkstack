/**
 * Result assembly for the `metric-window` collector. The complete-minute window
 * math + seconds-since-last helper are shared across the observability plugins
 * and live in `@checkstack/healthcheck-common` (`health-window.ts`); this file
 * keeps only the metric-specific folds (multi-series aggregation, the read-time
 * counter rate math with reset detection + delta flavor) and result assembly.
 * IO-free (the DB reads live in `./reader`).
 */

import type {
  CounterKind,
  MetricType,
  MetricWindowResult,
  RatioOperandField,
} from "@checkstack/metricstream-common";
import { computeSecondsSinceLast } from "@checkstack/healthcheck-common";
import type {
  SeriesWindowAggregate,
  SeriesCumulativePoint,
} from "../storage";
import { combineWindowAggregates } from "../storage/buckets";

/**
 * Sum the read-time INCREASE of a cumulative counter across every matching
 * series over the window. Points are ordered by series then bucket; within one
 * series, successive cumulative `last` values are differenced. A DECREASE marks
 * a counter RESET (a restart / rollover): the post-reset value is itself the
 * increment (`delta = next.last`), never a negative number. Only positive
 * deltas contribute, so the total is monotonic. Returns 0 for a series with
 * fewer than two points (no interval to measure).
 */
export function sumCumulativeIncrease(points: SeriesCumulativePoint[]): number {
  let increase = 0;
  let prevSeriesId: string | null = null;
  let prevLast = 0;
  for (const point of points) {
    if (point.seriesId !== prevSeriesId) {
      // First point of a new series: establishes the baseline, no increment.
      prevSeriesId = point.seriesId;
      prevLast = point.last;
      continue;
    }
    increase += point.last < prevLast ? point.last : point.last - prevLast;
    prevLast = point.last;
  }
  return increase;
}

/**
 * Derive `{ ratePerSecond, increase }` for the selection over the window.
 *
 * - GAUGES (and any non-counter): both 0 - rate/increase are counters-only (the
 *   result-field `.describe()` says so).
 * - DELTA counters: the window's summed per-interval increments
 *   (`aggregate.deltaSum`) ARE the increase; rate divides by the window.
 * - CUMULATIVE counters: the increase is the reset-aware sum of successive
 *   cumulative diffs (`sumCumulativeIncrease`).
 *
 * The rate denominator is the COMPLETE-minute window (`windowMinutes * 60`), so
 * a partial in-progress minute cannot deflate the elapsed time.
 */
export function computeCounterRate({
  metricType,
  counterKind,
  aggregate,
  cumulativePoints,
  windowMinutes,
}: {
  metricType: MetricType | null;
  counterKind: CounterKind | null;
  aggregate: SeriesWindowAggregate;
  cumulativePoints: SeriesCumulativePoint[];
  windowMinutes: number;
}): { ratePerSecond: number; increase: number } {
  if (metricType !== "counter") return { ratePerSecond: 0, increase: 0 };
  const increase =
    counterKind === "delta"
      ? aggregate.deltaSum
      : sumCumulativeIncrease(cumulativePoints);
  const windowSeconds = Math.max(1, windowMinutes) * 60;
  return {
    ratePerSecond: round4(increase / windowSeconds),
    increase: round4(increase),
  };
}

/**
 * Assemble the `metric-window` result from already-read aggregates. Pure: all
 * IO is done by the caller. Multi-series folds: `min` of mins, `max` of maxs,
 * sum-weighted `avg` (sum / sampleCount), `last` = the latest sample by
 * `lastTs`. A window with no samples yields zeroed value fields (healthcheck
 * result fields must be numbers, never null); `sampleCount`/`seriesCount` let an
 * assertion tell "no data" apart from a genuine zero reading.
 */
export function buildMetricWindowResult({
  aggregate,
  metricType,
  counterKind,
  cumulativePoints,
  windowMinutes,
  now,
  lastSampleAt,
  streamCreatedAt,
}: {
  aggregate: SeriesWindowAggregate;
  metricType: MetricType | null;
  counterKind: CounterKind | null;
  cumulativePoints: SeriesCumulativePoint[];
  windowMinutes: number;
  now: Date;
  lastSampleAt: Date | null;
  streamCreatedAt: Date;
}): MetricWindowResult {
  const sampleCount = aggregate.sampleCount;
  const avgValue = sampleCount > 0 ? round4(aggregate.sum / sampleCount) : 0;
  const { ratePerSecond, increase } = computeCounterRate({
    metricType,
    counterKind,
    aggregate,
    cumulativePoints,
    windowMinutes,
  });
  return {
    lastValue: aggregate.last ?? 0,
    avgValue,
    minValue: aggregate.min ?? 0,
    maxValue: aggregate.max ?? 0,
    sampleCount,
    seriesCount: aggregate.seriesCount,
    ratePerSecond,
    increase,
    secondsSinceLastSample: computeSecondsSinceLast({
      now,
      lastAt: lastSampleAt,
      streamCreatedAt,
    }),
  };
}

/** The ratio fields a ratio-enabled `metric-window` result carries. */
export interface MetricWindowRatioFields {
  ratio: number;
  ratioEvaluated: boolean;
  denominatorValue: number;
  denominatorSampleCount: number;
}

/**
 * Divide the numerator selection's `numeratorField` by the denominator
 * selection's `denominatorField`. Both results were built over the SAME
 * whole-minute window, so counter increases line up, and both went through the
 * reset-aware counter math.
 *
 * The ratio is SKIPPED (`ratioEvaluated: false`, `ratio: 0`) when the
 * denominator selection had no samples, when its value is not positive, or when
 * it is below `minDenominator`. That keeps "1 error out of 1 request at night"
 * from reading as a 100% error rate. A numerator with no data is NOT a skip:
 * zero errors out of N requests is a real ratio of 0.
 *
 * Rounded to 6 decimals: an error rate of 3 / 50,000 (0.00006) must not
 * round to 0 or 0.0001.
 */
export function computeRatio({
  numerator,
  denominator,
  numeratorField,
  denominatorField,
  minDenominator,
}: {
  numerator: MetricWindowResult;
  denominator: MetricWindowResult;
  numeratorField: RatioOperandField;
  denominatorField: RatioOperandField;
  minDenominator?: number;
}): MetricWindowRatioFields {
  const denominatorValue = denominator[denominatorField];
  const denominatorSampleCount = denominator.sampleCount;
  const evaluated =
    denominatorSampleCount > 0 &&
    denominatorValue > 0 &&
    denominatorValue >= (minDenominator ?? 0);
  return {
    ratio: evaluated
      ? round6(numerator[numeratorField] / denominatorValue)
      : 0,
    ratioEvaluated: evaluated,
    denominatorValue,
    denominatorSampleCount,
  };
}

/**
 * One side (numerator or denominator) of a `groupBy` ratio, read once for ALL
 * its series: per-series aggregates and cumulative points, plus each series'
 * labels to group by.
 */
export interface GroupedRatioSide {
  metricType: MetricType | null;
  counterKind: CounterKind | null;
  seriesIds: string[];
  /** Labels of each series, in `seriesIds` order. */
  seriesLabels: Array<Record<string, string>>;
  perSeries: Map<string, SeriesWindowAggregate>;
  /** Ordered by series then bucket (filtering a subset keeps that order). */
  cumulativePoints: SeriesCumulativePoint[];
}

/** The `groupBy` result fields of a ratio-enabled `metric-window` result. */
export interface MetricWindowGroupFields {
  worstGroup: string;
  worstGroupRatio: number;
  groupsEvaluated: number;
}

/** Map each value of label `groupBy` to the series ids that carry it. */
function groupSeriesIds({
  side,
  groupBy,
}: {
  side: GroupedRatioSide;
  groupBy: string;
}): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const [index, id] of side.seriesIds.entries()) {
    const value = side.seriesLabels[index]?.[groupBy];
    // A series without the label cannot be attributed to a group.
    if (value === undefined) continue;
    const ids = groups.get(value) ?? [];
    ids.push(id);
    groups.set(value, ids);
  }
  return groups;
}

/** Build one group's `MetricWindowResult` from the side's per-series reads. */
function groupResult({
  side,
  ids,
  windowMinutes,
  now,
  streamCreatedAt,
}: {
  side: GroupedRatioSide;
  ids: string[];
  windowMinutes: number;
  now: Date;
  streamCreatedAt: Date;
}): MetricWindowResult {
  const idSet = new Set(ids);
  const parts = ids
    .map((id) => side.perSeries.get(id))
    .filter((part): part is SeriesWindowAggregate => part !== undefined);
  return buildMetricWindowResult({
    aggregate: combineWindowAggregates({ parts, seriesCount: parts.length }),
    metricType: side.metricType,
    counterKind: side.counterKind,
    cumulativePoints: side.cumulativePoints.filter((point) =>
      idSet.has(point.seriesId),
    ),
    windowMinutes,
    now,
    // Staleness is not reported per group.
    lastSampleAt: null,
    streamCreatedAt,
  });
}

/**
 * The ratio PER VALUE of label `groupBy` (e.g. one error rate per tRPC
 * procedure), reporting the worst evaluated group. Each group goes through the
 * same math as the overall ratio: reset-aware counter increase per series,
 * summed within the group, then {@link computeRatio} with `minDenominator`
 * applied PER GROUP.
 *
 * Groups are the union of both sides' label values. A group present only in
 * the numerator has no denominator and is skipped; a group present only in the
 * denominator has a real ratio of 0. Ties on the worst ratio go to the
 * alphabetically first group, so the reported group is stable run to run.
 */
export function computeGroupedRatio({
  numerator,
  denominator,
  groupBy,
  numeratorField,
  denominatorField,
  minDenominator,
  windowMinutes,
  now,
  streamCreatedAt,
}: {
  numerator: GroupedRatioSide;
  denominator: GroupedRatioSide;
  groupBy: string;
  numeratorField: RatioOperandField;
  denominatorField: RatioOperandField;
  minDenominator?: number;
  windowMinutes: number;
  now: Date;
  streamCreatedAt: Date;
}): MetricWindowGroupFields {
  const numeratorGroups = groupSeriesIds({ side: numerator, groupBy });
  const denominatorGroups = groupSeriesIds({ side: denominator, groupBy });
  const groupValues = [
    ...new Set([...numeratorGroups.keys(), ...denominatorGroups.keys()]),
  ].toSorted();

  let worst: { group: string; ratio: number } | null = null;
  let groupsEvaluated = 0;
  for (const group of groupValues) {
    const shared = { windowMinutes, now, streamCreatedAt };
    const { ratio, ratioEvaluated } = computeRatio({
      numerator: groupResult({
        side: numerator,
        ids: numeratorGroups.get(group) ?? [],
        ...shared,
      }),
      denominator: groupResult({
        side: denominator,
        ids: denominatorGroups.get(group) ?? [],
        ...shared,
      }),
      numeratorField,
      denominatorField,
      minDenominator,
    });
    if (!ratioEvaluated) continue;
    groupsEvaluated += 1;
    if (worst === null || ratio > worst.ratio) worst = { group, ratio };
  }
  return {
    worstGroup: worst?.group ?? "",
    worstGroupRatio: worst?.ratio ?? 0,
    groupsEvaluated,
  };
}

/** Round to 6 decimals (small error rates stay distinguishable from 0). */
function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** Round to 4 decimals to keep rate metrics tidy for charts/assertions. */
function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
