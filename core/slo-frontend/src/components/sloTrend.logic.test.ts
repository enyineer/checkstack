import { describe, expect, it } from "bun:test";
import { toTrendSeries } from "./sloTrend.logic";

describe("toTrendSeries", () => {
  it("sorts snapshots oldest-first", () => {
    const series = toTrendSeries({
      snapshots: [
        { date: new Date("2026-06-03T00:00:00Z"), availabilityPercent: 99.9 },
        { date: new Date("2026-06-01T00:00:00Z"), availabilityPercent: 100 },
        { date: "2026-06-02T00:00:00Z", availabilityPercent: 99.5 },
      ],
    });
    expect(series.map((p) => p.y)).toEqual([100, 99.5, 99.9]);
    expect(series[0].x).toBeLessThan(series[1].x);
  });

  it("drops invalid dates and non-finite values", () => {
    const series = toTrendSeries({
      snapshots: [
        { date: "not a date", availabilityPercent: 99 },
        { date: new Date("2026-06-01T00:00:00Z"), availabilityPercent: Number.NaN },
        { date: new Date("2026-06-02T00:00:00Z"), availabilityPercent: 98 },
      ],
    });
    expect(series).toHaveLength(1);
    expect(series[0].y).toBe(98);
  });

  it("keeps the later value when two snapshots share an instant", () => {
    const date = new Date("2026-06-01T00:00:00Z");
    const series = toTrendSeries({
      snapshots: [
        { date, availabilityPercent: 90 },
        { date, availabilityPercent: 95 },
      ],
    });
    expect(series).toEqual([{ x: date.getTime(), y: 95 }]);
  });

  it("returns an empty series for no snapshots", () => {
    expect(toTrendSeries({ snapshots: [] })).toEqual([]);
  });
});
