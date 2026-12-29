import { describe, it, expect } from "bun:test";
import type { MetricBucketPoint } from "@checkstack/metricstream-common";
import {
  resolveGrain,
  foldMetricPointsByHour,
  mergeMetricPoints,
  MINUTE_TIER_MAX_MS,
} from "./buckets-merge";
import { partitionWindowAtBoundary, rollupBoundary } from "../storage";

const HOUR = 3_600_000;

describe("resolveGrain", () => {
  const boundary = new Date(0);
  it("honors an explicit grain", () => {
    const from = new Date(0);
    const to = new Date(10 * HOUR);
    expect(resolveGrain({ from, to, explicit: "minute", boundary })).toBe("minute");
  });

  it("picks minute for a narrow window and hour for a wide one", () => {
    const from = new Date(0);
    expect(
      resolveGrain({ from, to: new Date(MINUTE_TIER_MAX_MS), boundary }),
    ).toBe("minute");
    expect(
      resolveGrain({ from, to: new Date(MINUTE_TIER_MAX_MS + 1), boundary }),
    ).toBe("hour");
  });

  it("answers in hours where the minutes are gone, whatever was wanted", () => {
    const now = new Date(100 * HOUR);
    const minutesFrom = new Date(52 * HOUR);
    const window = (fromMs: number) => ({
      from: new Date(fromMs),
      to: new Date(fromMs + 2 * HOUR),
      explicit: "minute" as const,
      boundary: minutesFrom,
    });
    expect(resolveGrain(window(20 * HOUR))).toBe("hour");
    // A two-hour window that starts before the boundary, and "the last 48 hours"
    // picked a few moments ago.
    expect(resolveGrain(window(51 * HOUR))).toBe("hour");
    expect(
      resolveGrain({ ...window(52 * HOUR - 60_000), to: now }),
    ).toBe("minute");
  });
});

describe("partitionWindowAtBoundary", () => {
  const boundary = new Date(10 * HOUR);

  it("splits a window straddling the boundary into coarse + fine", () => {
    const { coarse, fine } = partitionWindowAtBoundary({
      from: new Date(5 * HOUR),
      to: new Date(15 * HOUR),
      boundary,
    });
    expect(coarse).toEqual({ from: new Date(5 * HOUR), to: boundary });
    expect(fine).toEqual({ from: boundary, to: new Date(15 * HOUR) });
  });

  it("returns only coarse for a fully-old window", () => {
    const { coarse, fine } = partitionWindowAtBoundary({
      from: new Date(0),
      to: new Date(5 * HOUR),
      boundary,
    });
    expect(coarse).toBeDefined();
    expect(fine).toBeUndefined();
  });

  it("returns only fine for a fully-recent window", () => {
    const { coarse, fine } = partitionWindowAtBoundary({
      from: new Date(11 * HOUR),
      to: new Date(15 * HOUR),
      boundary,
    });
    expect(coarse).toBeUndefined();
    expect(fine).toBeDefined();
  });
});

describe("rollupBoundary", () => {
  it("subtracts the minute retention from now", () => {
    const now = new Date("2026-01-02T00:00:00Z");
    expect(
      rollupBoundary({ now, minuteRetentionHours: 24 }).toISOString(),
    ).toBe("2026-01-01T00:00:00.000Z");
  });
});

const point = (bucketMs: number, over: Partial<MetricBucketPoint> = {}): MetricBucketPoint => ({
  bucketStart: new Date(bucketMs),
  count: 1,
  sum: 10,
  min: 10,
  max: 10,
  last: 10,
  lastTs: new Date(bucketMs),
  deltaSum: 0,
  increase: 0,
  ...over,
});

describe("foldMetricPointsByHour", () => {
  it("folds minute points into hour buckets with correct fold rules", () => {
    const folded = foldMetricPointsByHour([
      point(0, { count: 2, sum: 20, min: 5, max: 15, last: 15, lastTs: new Date(0) }),
      point(60_000, { count: 3, sum: 33, min: 3, max: 20, last: 11, lastTs: new Date(60_000) }),
    ]);
    expect(folded).toHaveLength(1);
    const [p] = folded;
    expect(p.count).toBe(5);
    expect(p.sum).toBe(53);
    expect(p.min).toBe(3);
    expect(p.max).toBe(20);
    // last = the sample with the greatest lastTs (minute 1 -> 11).
    expect(p.last).toBe(11);
  });

  it("sums the per-series counter increase of the folded minutes", () => {
    const folded = foldMetricPointsByHour([
      point(0, { increase: 40, increasePerSecond: 4 }),
      point(60_000, { increase: 2, increasePerSecond: 0.5 }),
    ]);
    expect(folded[0].increasePerSecond).toBe(4.5);
    expect(folded[0].increase).toBe(42);
  });
});

describe("mergeMetricPoints", () => {
  it("folds identical bucketStarts across two tiers and sorts", () => {
    const merged = mergeMetricPoints(
      [point(HOUR, { count: 1, sum: 10 })],
      [point(HOUR, { count: 4, sum: 40 }), point(2 * HOUR, { count: 1, sum: 5 })],
    );
    expect(merged.map((p) => p.bucketStart.getTime())).toEqual([HOUR, 2 * HOUR]);
    expect(merged[0].count).toBe(5);
    expect(merged[0].sum).toBe(50);
  });

  it("sums the counter increase of identical bucketStarts", () => {
    const merged = mergeMetricPoints(
      [point(HOUR, { increase: 5 })],
      [point(HOUR, { increase: 7 })],
    );
    expect(merged[0].increase).toBe(12);
  });
});
