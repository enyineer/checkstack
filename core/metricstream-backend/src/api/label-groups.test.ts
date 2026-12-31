import { describe, expect, it } from "bun:test";
import type { SeriesTotals } from "./buckets-merge";
import { splitByLabel } from "./label-groups";

const total = (over: Partial<SeriesTotals> = {}): SeriesTotals => ({
  count: 10,
  sum: 100,
  min: 1,
  max: 20,
  deltaSum: 0,
  increase: 0,
  ...over,
});

/** `n` values, the later ones larger; two series each. */
function setup(n: number) {
  const series = Array.from({ length: n * 2 }, (_, i) => ({
    id: `s${i}`,
    value: `v${String(Math.floor(i / 2)).padStart(2, "0")}`,
  }));
  const totals = new Map(
    series.map((s, i) => [s.id, total({ sum: 10 * (Math.floor(i / 2) + 1) })]),
  );
  return { series, totals };
}

describe("splitByLabel", () => {
  it("keeps every value when they fit", () => {
    const split = splitByLabel({ ...setup(10), aggregation: "sum", limit: 10 });
    expect(split.groups).toHaveLength(10);
    expect(split.other).toBeNull();
  });

  it("keeps the nine largest of 14, not the first by name, and loses no series", () => {
    const { series, totals } = setup(14);
    const split = splitByLabel({ series, totals, aggregation: "sum", limit: 10 });
    expect(split.groups.map((g) => g.value)).toEqual(
      ["05", "06", "07", "08", "09", "10", "11", "12", "13"].map((n) => `v${n}`),
    );
    expect(split.other?.valueCount).toBe(5);
    const all = [...split.groups.flatMap((g) => g.seriesIds), ...(split.other?.seriesIds ?? [])];
    expect(all.toSorted()).toEqual(series.map((s) => s.id).toSorted());
  });

  it("compares by what is charted", () => {
    const series = ["steady", "spiky", "busy"].map((value) => ({ id: value, value }));
    const totals = new Map([
      ["steady", total({ sum: 900, count: 10, max: 90 })],
      ["spiky", total({ sum: 100, count: 10, max: 500 })],
      ["busy", total({ sum: 200, count: 400, max: 2, increase: 70 })],
    ]);
    const largest = (aggregation: "avg" | "max" | "count" | "rate") =>
      splitByLabel({ series, totals, aggregation, limit: 2 }).groups[0]?.value;
    expect(largest("avg")).toBe("steady");
    expect(largest("max")).toBe("spiky");
    expect(largest("count")).toBe("busy");
    expect(largest("rate")).toBe("busy");
  });

  it("keeps series without the label as a group of their own", () => {
    const split = splitByLabel({
      series: [
        { id: "a", value: null },
        { id: "b", value: "eu" },
      ],
      totals: new Map([
        ["a", total()],
        ["b", total()],
      ]),
      aggregation: "sum",
      limit: 10,
    });
    expect(split.groups.map((g) => g.value)).toEqual(["eu", null]);
  });

  it("does not count values without data in the window", () => {
    const { series, totals } = setup(12);
    for (const { id, value } of series) if (value < "v02") totals.delete(id);
    const split = splitByLabel({ series, totals, aggregation: "sum", limit: 10 });
    expect(split.groups).toHaveLength(10);
    expect(split.other).toBeNull();
  });
});
