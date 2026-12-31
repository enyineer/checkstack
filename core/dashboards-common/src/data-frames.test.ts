import { describe, expect, it } from "bun:test";
import {
  applyLegend,
  collectSeries,
  framesToTable,
  mergePoints,
  reduceSeries,
  toDashboardStatus,
  type DataFrame,
} from "./data-frames";

const points = [
  { t: 1, v: 4 },
  { t: 2, v: null },
  { t: 3, v: 2 },
  { t: 4, v: 6 },
];

describe("reduceSeries", () => {
  it("ignores nulls", () => {
    expect(reduceSeries({ series: { points }, reducer: "last" })).toBe(6);
    expect(reduceSeries({ series: { points }, reducer: "first" })).toBe(4);
    expect(reduceSeries({ series: { points }, reducer: "min" })).toBe(2);
    expect(reduceSeries({ series: { points }, reducer: "max" })).toBe(6);
    expect(reduceSeries({ series: { points }, reducer: "sum" })).toBe(12);
    expect(reduceSeries({ series: { points }, reducer: "mean" })).toBe(4);
    expect(reduceSeries({ series: { points }, reducer: "count" })).toBe(3);
  });

  it("returns null for empty series (count is 0)", () => {
    expect(reduceSeries({ series: { points: [] }, reducer: "mean" })).toBeNull();
    expect(reduceSeries({ series: { points: [{ t: 1, v: null }] }, reducer: "last" })).toBeNull();
    expect(reduceSeries({ series: { points: [] }, reducer: "count" })).toBe(0);
  });
});

describe("mergePoints", () => {
  const series = (values: Array<number | null>) => ({
    id: "s",
    name: "s",
    points: values.map((v, t) => ({ t, v })),
  });

  it("leaves a short series alone", () => {
    const short = series([1, 2, 3]);
    expect(mergePoints({ series: short, max: 3 })).toBe(short);
  });

  it("keeps the total of counts, also around gaps", () => {
    const long = { ...series([5, null, 7, 1, null, null, 40, 2, 3, 1]), unit: "count" };
    const merged = mergePoints({ series: long, max: 4 });
    expect(merged.points.length).toBeLessThanOrEqual(4);
    const size = merged.merged?.size ?? 1;
    const drawn = merged.points.reduce((sum, p) => sum + (p.v ?? 0) * size, 0);
    expect(drawn).toBeCloseTo(59, 6);
    // The one spike is flattened in the drawing, never in the figures.
    expect(reduceSeries({ series: merged, reducer: "max" })).toBe(40);
    expect(reduceSeries({ series: merged, reducer: "sum" })).toBe(59);
    expect(reduceSeries({ series: merged, reducer: "last" })).toBe(1);
    expect(reduceSeries({ series: merged, reducer: "count" })).toBe(7);
  });

  it("averages whole numbers that are no counts", () => {
    const rate = { ...series([100, null, 100, null]), unit: "percent" };
    expect(mergePoints({ series: rate, max: 2 }).points.map((p) => p.v)).toEqual([100, 100]);
  });

  it("averages measurements over the values there are", () => {
    const merged = mergePoints({ series: series([1.5, null, 2.5, 3.5]), max: 2 });
    expect(merged.points.map((p) => p.v)).toEqual([1.5, 3]);
    expect(merged.merged?.counts).toBe(false);
  });
});

const frames: DataFrame[] = [
  {
    kind: "timeseries",
    series: [
      { id: "a", name: "api", unit: "ms", points },
      { id: "b", name: "db", unit: "ms", points: [{ t: 1, v: 1 }] },
    ],
  },
  {
    kind: "table",
    columns: [{ key: "series", label: "Name", type: "string" }],
    rows: [{ series: "extra" }],
  },
];

describe("framesToTable", () => {
  it("reduces series to rows and merges table frames", () => {
    const table = framesToTable({ frames, reducer: "max" });
    expect(table.columns.map((c) => c.key)).toEqual(["series", "value"]);
    expect(table.columns[1].unit).toBe("ms");
    expect(table.rows).toEqual([
      { series: "api", value: 6 },
      { series: "db", value: 1 },
      { series: "extra" },
    ]);
  });

  it("flattens logs to time/level/message rows", () => {
    const table = framesToTable({
      frames: [
        {
          kind: "logs",
          entries: [{ id: "1", ts: 5, level: "error", message: "boom" }],
        },
      ],
    });
    expect(table.rows).toEqual([{ time: 5, level: "error", message: "boom" }]);
  });
});

describe("collectSeries / applyLegend", () => {
  it("collects series and applies legend templates", () => {
    expect(collectSeries({ frames }).map((s) => s.id)).toEqual(["a", "b"]);
    const renamed = applyLegend({ frames, legend: "p95 {{name}}" });
    expect(collectSeries({ frames: renamed }).map((s) => s.name)).toEqual([
      "p95 api",
      "p95 db",
    ]);
    expect(applyLegend({ frames, legend: undefined })).toBe(frames);
  });
});

describe("toDashboardStatus", () => {
  it("maps known vocabularies", () => {
    expect(toDashboardStatus("Healthy")).toBe("healthy");
    expect(toDashboardStatus("degraded")).toBe("degraded");
    expect(toDashboardStatus("unhealthy")).toBe("unhealthy");
    expect(toDashboardStatus("breaching")).toBe("unhealthy");
    expect(toDashboardStatus(null)).toBe("unknown");
  });
});
