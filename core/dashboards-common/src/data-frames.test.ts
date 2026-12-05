import { describe, expect, it } from "bun:test";
import {
  applyLegend,
  collectSeries,
  framesToTable,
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
    expect(reduceSeries({ points, reducer: "last" })).toBe(6);
    expect(reduceSeries({ points, reducer: "first" })).toBe(4);
    expect(reduceSeries({ points, reducer: "min" })).toBe(2);
    expect(reduceSeries({ points, reducer: "max" })).toBe(6);
    expect(reduceSeries({ points, reducer: "sum" })).toBe(12);
    expect(reduceSeries({ points, reducer: "mean" })).toBe(4);
    expect(reduceSeries({ points, reducer: "count" })).toBe(3);
  });

  it("returns null for empty series (count is 0)", () => {
    expect(reduceSeries({ points: [], reducer: "mean" })).toBeNull();
    expect(reduceSeries({ points: [{ t: 1, v: null }], reducer: "last" })).toBeNull();
    expect(reduceSeries({ points: [], reducer: "count" })).toBe(0);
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
