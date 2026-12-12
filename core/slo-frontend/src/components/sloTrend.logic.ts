import type { SeriesPoint } from "@checkstack/ui";

/** The slice of a daily snapshot the availability trend needs. */
export interface TrendSnapshot {
  date: Date | string;
  availabilityPercent: number;
}

/**
 * Daily snapshots as an oldest-first series. Unsortable / non-finite entries
 * are dropped (a bad snapshot must not poison the axis), and two snapshots on
 * the same instant keep the later one.
 */
export function toTrendSeries({
  snapshots,
}: {
  snapshots: ReadonlyArray<TrendSnapshot>;
}): SeriesPoint[] {
  const byTime = new Map<number, number>();
  for (const snapshot of snapshots) {
    const x = new Date(snapshot.date).getTime();
    if (!Number.isFinite(x) || !Number.isFinite(snapshot.availabilityPercent)) {
      continue;
    }
    byTime.set(x, snapshot.availabilityPercent);
  }
  return [...byTime.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([x, y]) => ({ x, y }));
}
