import { describe, expect, it } from "bun:test";
import { sumSeverityPointsAcrossStreams } from "./multi-stream";

describe("sumSeverityPointsAcrossStreams", () => {
  const t0 = new Date("2026-01-01T00:00:00Z");
  const t1 = new Date("2026-01-01T00:01:00Z");

  it("sums counts per (bucket, band) across streams, oldest bucket first", () => {
    const merged = sumSeverityPointsAcrossStreams([
      [
        { bucketStart: t1, band: "error", count: 2 },
        { bucketStart: t0, band: "info", count: 5 },
      ],
      [
        { bucketStart: t1, band: "error", count: 3 },
        { bucketStart: t1, band: "info", count: 1 },
      ],
    ]);
    expect(merged).toEqual([
      { bucketStart: t0, band: "info", count: 5 },
      { bucketStart: t1, band: "error", count: 5 },
      { bucketStart: t1, band: "info", count: 1 },
    ]);
  });

  it("does not mutate the input points", () => {
    const point = { bucketStart: t0, band: "warn" as const, count: 1 };
    sumSeverityPointsAcrossStreams([[point], [{ ...point }]]);
    expect(point.count).toBe(1);
  });
});
