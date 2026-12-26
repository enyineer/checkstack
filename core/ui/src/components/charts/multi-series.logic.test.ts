import { describe, expect, it } from "bun:test";
import type { SeriesPoint } from "./chart-math";
import {
  bandPath,
  barsPath,
  downsampleM4,
  layoutPointerX,
  linePath,
  nearestSortedIndex,
  nextHiddenSet,
  stackSeries,
  unionXs,
  valueAt,
} from "./multi-series.logic";

const pts = (ys: Array<number | null>): SeriesPoint[] =>
  ys.map((y, i) => ({ x: i, y }));

describe("downsampleM4", () => {
  it("returns small series untouched", () => {
    const p = pts([1, 2, 3]);
    expect(downsampleM4({ points: p, columns: 10 })).toBe(p);
  });

  it("keeps spikes and dips of a huge series within a point budget", () => {
    const p = pts(Array.from({ length: 100_000 }, (_, i) => (i % 1000 === 500 ? 999 : (i % 7))));
    p[40_000] = { x: 40_000, y: -50 };
    const out = downsampleM4({ points: p, columns: 200 });
    expect(out.length).toBeLessThanOrEqual(200 * 4);
    expect(Math.max(...out.map((q) => q.y ?? 0))).toBe(999);
    expect(Math.min(...out.map((q) => q.y ?? 0))).toBe(-50);
    // Still time ordered.
    for (let i = 1; i < out.length; i += 1) {
      expect(out[i].x).toBeGreaterThanOrEqual(out[i - 1].x);
    }
  });

  it("keeps gaps so they are never bridged", () => {
    const ys = Array.from({ length: 4000 }, (_, i) => (i >= 1000 && i < 3000 ? null : i));
    const out = downsampleM4({ points: pts(ys), columns: 100 });
    expect(out.some((q) => q.y === null)).toBe(true);
    expect(out.filter((q) => q.y !== null).every((q) => q.x < 1000 || q.x >= 3000)).toBe(true);
  });
});

describe("layoutPointerX", () => {
  it("reads the pointer in the chart's own pixels on a zoomed wall screen", () => {
    // A 400 px chart at left 100, drawn 1.5 times as large: 600 px on screen.
    const rect = { left: 100, width: 600 };
    expect(layoutPointerX({ clientX: 100, rect, layoutWidth: 400 })).toBe(0);
    expect(layoutPointerX({ clientX: 400, rect, layoutWidth: 400 })).toBe(200);
    expect(layoutPointerX({ clientX: 700, rect, layoutWidth: 400 })).toBe(400);
  });

  it("changes nothing without a zoom, or without a layout", () => {
    const rect = { left: 20, width: 400 };
    expect(layoutPointerX({ clientX: 120, rect, layoutWidth: 400 })).toBe(100);
    expect(layoutPointerX({ clientX: 120, rect, layoutWidth: 0 })).toBe(100);
  });
});

describe("hover lookups", () => {
  it("finds the nearest x by binary search", () => {
    const xs = [0, 10, 20, 100];
    expect(nearestSortedIndex({ sorted: xs, value: -5 })).toBe(0);
    expect(nearestSortedIndex({ sorted: xs, value: 4 })).toBe(0);
    expect(nearestSortedIndex({ sorted: xs, value: 16 })).toBe(2);
    expect(nearestSortedIndex({ sorted: xs, value: 70 })).toBe(3);
    expect(nearestSortedIndex({ sorted: [], value: 1 })).toBe(-1);
  });

  it("looks a value up exactly, distinguishing gap from absent", () => {
    const p = pts([5, null, 7]);
    expect(valueAt({ points: p, x: 0 })).toBe(5);
    expect(valueAt({ points: p, x: 1 })).toBeNull();
    expect(valueAt({ points: p, x: 1.5 })).toBeUndefined();
  });

  it("unions and sorts the x values of several series", () => {
    expect(
      unionXs({ series: [{ points: [{ x: 5, y: 1 }, { x: 1, y: 1 }] }, { points: [{ x: 3, y: 1 }] }] }),
    ).toEqual([1, 3, 5]);
  });
});

describe("stackSeries", () => {
  it("stacks bars cumulatively and leaves null slots for missing values", () => {
    const a = { id: "a", points: pts([1, 2, 3]) };
    const b = { id: "b", points: [{ x: 0, y: 10 }, { x: 2, y: 20 }] };
    const stacked = stackSeries({
      series: [a, b],
      xs: [0, 1, 2],
      interpolate: false,
    });
    expect(stacked.get("a")).toEqual([
      { x: 0, y0: 0, y1: 1 },
      { x: 1, y0: 0, y1: 2 },
      { x: 2, y0: 0, y1: 3 },
    ]);
    expect(stacked.get("b")).toEqual([
      { x: 0, y0: 1, y1: 11 },
      null,
      { x: 2, y0: 3, y1: 23 },
    ]);
  });
});

describe("stackSeries for areas", () => {
  it("reads a slow series between its values, so the stack has no holes", () => {
    const fast = { id: "fast", points: pts([1, 1, 1, 1, 1]) };
    const slow = { id: "slow", points: [{ x: 0, y: 10 }, { x: 4, y: 30 }] };
    const stacked = stackSeries({ series: [fast, slow], xs: [0, 1, 2, 3, 4] });
    expect(stacked.get("slow")?.map((slot) => slot?.y1)).toEqual([11, 16, 21, 26, 31]);
  });

  it("keeps a real gap open", () => {
    const xs = Array.from({ length: 12 }, (_, i) => i);
    const holed = {
      id: "a",
      points: xs.filter((x) => x < 4 || x > 8).map((x) => ({ x, y: 1 })),
    };
    const stacked = stackSeries({ series: [holed], xs }).get("a") ?? [];
    expect(stacked.map((slot) => slot === null)).toEqual(xs.map((x) => x > 3 && x < 9));
  });
});

describe("paths", () => {
  it("draws one sub-path per run and leaves a lone point to its dot", () => {
    const d = linePath({
      projected: [
        { cx: 0, cy: 1 },
        { cx: 5, cy: 2 },
        null,
        { cx: 9, cy: 3 },
      ],
    });
    expect(d).toBe("M0,1L5,2");
  });

  it("closes band runs and skips single-point runs", () => {
    const d = bandPath({
      projected: [
        { cx: 0, upper: 1, lower: 10 },
        { cx: 5, upper: 2, lower: 10 },
        null,
        { cx: 9, upper: 3, lower: 10 },
      ],
    });
    expect(d).toBe("M0,1L0,1L5,2L5,10L0,10Z");
  });

  it("draws every bar into one path and skips zero-height bars", () => {
    const d = barsPath({
      bars: [
        { cx: 10, width: 4, top: 5, bottom: 20 },
        { cx: 20, width: 4, top: 20, bottom: 20 },
      ],
    });
    expect(d).toBe("M8,5h4v15h-4Z");
  });
});

describe("nextHiddenSet", () => {
  const all = ["a", "b", "c"];
  it("isolates a series, and un-isolates when it is the only one shown", () => {
    const isolated = nextHiddenSet({ hidden: new Set(), allIds: all, id: "b", isolate: true });
    expect([...isolated].toSorted()).toEqual(["a", "c"]);
    expect(nextHiddenSet({ hidden: isolated, allIds: all, id: "b", isolate: true }).size).toBe(0);
  });

  it("toggles one series and never hides them all", () => {
    const one = nextHiddenSet({ hidden: new Set(), allIds: all, id: "a", isolate: false });
    expect([...one]).toEqual(["a"]);
    const two = nextHiddenSet({ hidden: one, allIds: all, id: "b", isolate: false });
    expect([...two].toSorted()).toEqual(["a", "b"]);
    expect(nextHiddenSet({ hidden: two, allIds: all, id: "c", isolate: false }).size).toBe(0);
    expect(nextHiddenSet({ hidden: one, allIds: all, id: "a", isolate: false }).size).toBe(0);
  });
});
