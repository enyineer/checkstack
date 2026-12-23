import { describe, expect, it } from "bun:test";
import type { SeriesPoint } from "./chart-math";
import {
  barBudget,
  barSlots,
  breakAtGaps,
  groupNeighbours,
  pointMarks,
  readingNear,
  usualGap,
  valuesAtXs,
} from "./series-marks";

const MINUTE = 60_000;

/** Six hours on a one-minute grid, with a value every `every` minutes. */
function onMinuteGrid({ every, silent }: { every: number; silent?: [number, number] }) {
  return Array.from({ length: 360 }, (_, i): SeriesPoint => {
    const quiet = silent !== undefined && i > silent[0] && i < silent[1];
    return { x: i * MINUTE, y: i % every === 0 && !quiet ? i : null };
  });
}

const breaks = (points: ReadonlyArray<SeriesPoint>) =>
  points.filter((p) => p.y === null).length;

describe("breakAtGaps", () => {
  for (const every of [1, 5, 15]) {
    it(`draws a metric that reports every ${every} min as one unbroken line`, () => {
      const points = onMinuteGrid({ every });
      expect(usualGap({ points })).toBe(every * MINUTE);
      const broken = breakAtGaps({ points });
      expect(breaks(broken)).toBe(0);
      expect(broken).toHaveLength(360 / every);
    });

    it(`still breaks a ${every} min metric at a real gap`, () => {
      // One hour of silence for the fast ones, four missed values for 15 min.
      const points = onMinuteGrid({ every, silent: [60, 60 + Math.max(60, every * 4)] });
      expect(breaks(breakAtGaps({ points }))).toBe(1);
    });
  }

  it("keeps every value and needs no grid", () => {
    const points = [0, 5, 10, 60, 65].map((m) => ({ x: m * MINUTE, y: m }));
    const broken = breakAtGaps({ points });
    expect(broken.filter((p) => p.y !== null)).toEqual(points);
    expect(breaks(broken)).toBe(1);
  });

  it("handles no point, one point and only empty slots", () => {
    expect(breakAtGaps({ points: [] })).toEqual([]);
    expect(breakAtGaps({ points: [{ x: 1, y: null }] })).toEqual([]);
    expect(breakAtGaps({ points: [{ x: 1, y: 2 }] })).toEqual([{ x: 1, y: 2 }]);
  });
});

describe("valuesAtXs and readingNear", () => {
  const points = onMinuteGrid({ every: 5, silent: [60, 120] });

  it("reads a slow series between two values, but never inside a gap", () => {
    const xs = [0, 2.5, 5, 90, 122.5].map((m) => m * MINUTE);
    expect(valuesAtXs({ broken: breakAtGaps({ points }), xs })).toEqual([
      0, 2.5, 5, null, 122.5,
    ]);
  });

  it("finds the nearest reading within reach", () => {
    const within = 5 * MINUTE;
    expect(readingNear({ points, x: 13 * MINUTE, within })).toBe(15);
    expect(readingNear({ points, x: 15 * MINUTE, within })).toBe(15);
    expect(readingNear({ points, x: 90 * MINUTE, within })).toBeUndefined();
  });
});

describe("pointMarks", () => {
  it("marks only points without neighbours", () => {
    const at = (cx: number) => ({ cx, cy: 0 });
    expect(pointMarks({ projected: [at(0)] })).toEqual([at(0)]);
    expect(pointMarks({ projected: [at(0), at(1), null, at(2), null, null, at(3)] })).toEqual([
      at(2),
      at(3),
    ]);
  });
});

describe("bars", () => {
  it("fits one bar per 3px and never none", () => {
    expect(barBudget({ width: 240 })).toBe(80);
    expect(barBudget({ width: 0 })).toBe(1);
  });

  it("keeps every bar visible and inside the box", () => {
    for (const width of [240, 960]) {
      for (const count of [1, 7, barBudget({ width })]) {
        const slots = barSlots({ count, width, maxBarPx: 40 });
        expect(slots.bar).toBeGreaterThan(0);
        expect(slots.bar).toBeLessThanOrEqual(40);
        expect(slots.xOf(count - 1) + slots.inset + slots.bar).toBeLessThanOrEqual(width + 0.001);
      }
    }
  });

  it("groups neighbours evenly and loses none", () => {
    const items = Array.from({ length: 1000 }, (_, i) => i);
    const groups = groupNeighbours({ items, max: 80 });
    expect(groups).toHaveLength(80);
    expect(groups.flatMap((g) => g.items)).toEqual(items);
    for (const g of groups) expect(g.items[0]).toBe(g.from);
    expect(groupNeighbours({ items: [], max: 80 })).toEqual([]);
  });
});
