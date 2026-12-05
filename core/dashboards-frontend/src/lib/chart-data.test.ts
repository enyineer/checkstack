import { describe, expect, it } from "bun:test";
import {
  allIntegers,
  bucketSeries,
  legendSummary,
  niceBucketMs,
  toChartRows,
  uniqueSeriesIds,
  valueExtent,
} from "./chart-data";

describe("toChartRows", () => {
  it("pivots by time and fills gaps with null", () => {
    const rows = toChartRows({
      series: [
        {
          id: "a",
          name: "A",
          points: [
            { t: 2, v: 1 },
            { t: 1, v: 3 },
          ],
        },
        { id: "b", name: "B", points: [{ t: 2, v: 5 }] },
      ],
    });
    expect(rows).toEqual([
      { t: 1, a: 3, b: null },
      { t: 2, a: 1, b: 5 },
    ]);
  });
});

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

describe("valueExtent", () => {
  it("ignores nulls and returns undefined when empty", () => {
    expect(
      valueExtent({
        series: [
          {
            id: "a",
            name: "a",
            points: [
              { t: 1, v: null },
              { t: 2, v: -3 },
              { t: 3, v: 9 },
            ],
          },
        ],
      }),
    ).toEqual({ min: -3, max: 9 });
    expect(valueExtent({ series: [] })).toBeUndefined();
  });
});

describe("bar bucketing", () => {
  const MIN = 60_000;
  const series = (id: string, points: Array<[number, number | null]>) => ({
    id,
    name: id,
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

  it("detects whole-number series", () => {
    expect(
      allIntegers({
        series: [
          series("a", [
            [0, 1],
            [1, null],
          ]),
        ],
      }),
    ).toBe(true);
    expect(allIntegers({ series: [series("a", [[0, 0.5]])] })).toBe(false);
  });
});

describe("legendSummary", () => {
  const MIN = 60_000;
  const s = (id: string, points: Array<[number, number]>) => ({
    id,
    name: id,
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
