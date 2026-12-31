import { describe, expect, it } from "bun:test";
import { mergePoints } from "@checkstack/dashboards-common";
import {
  allIntegers,
  bucketSeries,
  legendSummary,
  niceBucketMs,
  uniqueSeriesIds,
} from "./chart-data";

describe("uniqueSeriesIds", () => {
  it("suffixes duplicate ids", () => {
    const out = uniqueSeriesIds({
      series: [
        { id: "x", name: "1", points: [] },
        { id: "x", name: "2", points: [] },
        { id: "y", name: "3", points: [] },
      ],
    });
    expect(out.map((s) => s.id)).toEqual(["x", "x#1", "y"]);
  });
});

describe("bar bucketing", () => {
  const MIN = 60_000;
  const series = (id: string, points: Array<[number, number | null]>) => ({
    id,
    name: id,
    ...(id === "fail" ? { unit: "count" } : {}),
    points: points.map(([t, v]) => ({ t, v })),
  });

  it("picks the smallest nice interval that fits", () => {
    expect(niceBucketMs({ spanMs: 6 * 60 * MIN, maxBuckets: 40 })).toBe(
      10 * MIN,
    );
    expect(niceBucketMs({ spanMs: 60 * MIN, maxBuckets: 60 })).toBe(MIN);
    expect(niceBucketMs({ spanMs: 7 * 24 * 60 * MIN, maxBuckets: 30 })).toBe(
      6 * 60 * MIN,
    );
  });

  it("sums counts per bucket and fills empty buckets with 0", () => {
    const rows = bucketSeries({
      series: [
        series("fail", [
          [0, 1],
          [MIN, 2],
          [11 * MIN, 1],
        ]),
      ],
      from: 0,
      to: 30 * MIN,
      bucketMs: 10 * MIN,
    });
    expect(rows.map((r) => r.fail)).toEqual([3, 1, 0]);
    expect(rows[0].t).toBe(5 * MIN);
  });

  // LATE-6: bars on a wall screen, whose points were merged by the server.
  it("draws the same total from merged points", () => {
    const raw = series(
      "fail",
      Array.from({ length: 1440 }, (_, i) => [i * MIN, i % 7]),
    );
    const total = raw.points.reduce((sum, p) => sum + (p.v ?? 0), 0);
    const merged = mergePoints({ series: raw, max: 300 });
    expect(merged.points).toHaveLength(288);
    const range = { from: 0, to: 1440 * MIN, bucketMs: 60 * MIN };
    const rows = bucketSeries({ series: [merged], ...range });
    expect(rows.reduce((sum, row) => sum + (row.fail ?? 0), 0)).toBe(total);
    expect(legendSummary({ series: [merged], ...range }).values.get("fail")?.[0]).toBe(total);
  });

  it("averages measurements and leaves empty buckets null", () => {
    const rows = bucketSeries({
      series: [
        series("lat", [
          [0, 1.5],
          [MIN, 2.5],
        ]),
      ],
      from: 0,
      to: 20 * MIN,
      bucketMs: 10 * MIN,
    });
    expect(rows.map((r) => r.lat)).toEqual([2, null]);
  });

  it("averages whole numbers that are no counts: a rate, a latency", () => {
    const points = Array.from({ length: 60 }, (_, i) => ({ t: i * MIN, v: 100 }));
    const range = { from: 0, to: 60 * MIN, bucketMs: 10 * MIN };
    for (const unit of ["percent", "ms", undefined]) {
      const rate = [{ id: "rate", name: "rate", unit, points }];
      expect(bucketSeries({ series: rate, ...range }).map((r) => r.rate)).toEqual(
        Array.from({ length: 6 }, () => 100),
      );
      expect(legendSummary({ series: rate, ...range }).columns).toEqual(["Mean", "Max", "Last"]);
    }
  });

  it("sums what its data source calls additive", () => {
    const sent = [{ ...series("sent", [[0, 1.5], [MIN, 2.5]]), unit: "bytes", additive: true }];
    const rows = bucketSeries({ series: sent, from: 0, to: 10 * MIN, bucketMs: 10 * MIN });
    expect(rows.map((r) => r.sent)).toEqual([4]);
  });

  it("detects whole numbers", () => {
    const drawn = (...values: Array<number | null>) => ({
      points: values.map((y, x) => ({ x, y })),
    });
    expect(allIntegers({ series: [drawn(1, null)] })).toBe(true);
    expect(allIntegers({ series: [drawn(1), drawn(0.5)] })).toBe(false);
  });
});

describe("legendSummary", () => {
  const MIN = 60_000;
  const s = (id: string, points: Array<[number, number]>) => ({
    id,
    name: id,
    ...(id === "fail" ? { unit: "count" } : {}),
    points: points.map(([t, v]) => ({ t, v })),
  });

  it("sums count bars per bucket so the legend matches the bars", () => {
    const summary = legendSummary({
      series: [
        s("fail", [
          [0, 1],
          [MIN, 1],
          [2 * MIN, 1],
          [25 * MIN, 2],
        ]),
      ],
      bucketMs: 10 * MIN,
      from: 0,
      to: 30 * MIN,
    });
    expect(summary.columns).toEqual(["Total", "Peak", "Last"]);
    expect(summary.values.get("fail")).toEqual([5, 3, 2]);
  });

  it("uses mean/max/last for measurements", () => {
    const summary = legendSummary({
      series: [
        s("lat", [
          [0, 1.5],
          [MIN, 2.5],
        ]),
      ],
      bucketMs: undefined,
      from: 0,
      to: 10 * MIN,
    });
    expect(summary.columns).toEqual(["Mean", "Max", "Last"]);
    expect(summary.values.get("lat")).toEqual([2, 2.5, 2.5]);
  });
});
