/**
 * Which values of a label a grouped chart draws on their own, and what goes
 * into "Other". Pure; the reads run in the API service.
 */
import type { MetricAggregation } from "@checkstack/metricstream-common";
import type { SeriesTotals } from "./buckets-merge";

/** The series of one label value (`null`: the series without that label). */
export interface LabelGroup {
  value: string | null;
  seriesIds: string[];
}

/** One number per group to compare them by, in terms of what is charted. */
function groupSize({
  totals,
  aggregation,
}: {
  totals: ReadonlyArray<SeriesTotals>;
  aggregation: MetricAggregation;
}): number {
  const sum = (pick: (t: SeriesTotals) => number) =>
    totals.reduce((total, t) => total + pick(t), 0);
  switch (aggregation) {
    case "sum": {
      return sum((t) => t.sum);
    }
    case "count": {
      return sum((t) => t.count);
    }
    case "rate": {
      return sum((t) => t.deltaSum + t.increase);
    }
    case "min": {
      return Math.min(...totals.map((t) => t.min));
    }
    case "max": {
      return Math.max(...totals.map((t) => t.max));
    }
    case "avg":
    case "last": {
      return sum((t) => t.sum) / sum((t) => t.count);
    }
  }
}

/**
 * Split the series with data in the window by label value. At most `limit`
 * groups come out: all values when they fit, else the largest `limit - 1` and
 * everything else in `other`. So no sample is ever left out.
 *
 * Kept groups are ordered by name, not size: a chart gives colors in order, and
 * a color must not move to another value when the ranking changes.
 */
export function splitByLabel({
  series,
  totals,
  aggregation,
  limit,
}: {
  series: ReadonlyArray<{ id: string; value: string | null }>;
  totals: ReadonlyMap<string, SeriesTotals>;
  aggregation: MetricAggregation;
  limit: number;
}): {
  groups: LabelGroup[];
  other: { valueCount: number; seriesIds: string[] } | null;
} {
  const byValue = new Map<string | null, { seriesIds: string[]; totals: SeriesTotals[] }>();
  for (const { id, value } of series) {
    const total = totals.get(id);
    if (total === undefined || total.count === 0) continue;
    const group = byValue.get(value) ?? { seriesIds: [], totals: [] };
    group.seriesIds.push(id);
    group.totals.push(total);
    byValue.set(value, group);
  }
  const byName = (a: LabelGroup, b: LabelGroup) =>
    Number(a.value === null) - Number(b.value === null) ||
    (a.value ?? "").localeCompare(b.value ?? "", undefined, { numeric: true });
  const ranked = [...byValue]
    .map(([value, group]) => ({
      value,
      seriesIds: group.seriesIds,
      size: groupSize({ totals: group.totals, aggregation }),
    }))
    .toSorted((a, b) => b.size - a.size || byName(a, b));
  const kept = ranked.length <= limit ? ranked : ranked.slice(0, limit - 1);
  const rest = ranked.slice(kept.length);
  return {
    groups: kept.map(({ value, seriesIds }) => ({ value, seriesIds })).toSorted(byName),
    other:
      rest.length === 0
        ? null
        : { valueCount: rest.length, seriesIds: rest.flatMap((g) => g.seriesIds) },
  };
}
