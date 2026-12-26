import { describe, expect, it, beforeAll, afterAll } from "bun:test";
import { setClockPreference } from "../../formatting/clock";
import {
  axisGutter,
  dedupeTickLabels,
  formatTickNumber,
  niceTicks,
  tickDecimals,
  timeTicks,
} from "./chart-axis";

// These assertions are about the 24-hour rendering; the locale-driven default is covered in clock.test.ts.
beforeAll(() => setClockPreference("24h"));
afterAll(() => setClockPreference(undefined));

describe("niceTicks", () => {
  it("returns round ticks that cover the data", () => {
    const axis = niceTicks({ min: 0, max: 285, count: 4 });
    expect(axis.ticks).toEqual([0, 100, 200, 300]);
    expect(axis.domain).toEqual({ min: 0, max: 300 });
    expect(axis.step).toBe(100);
  });

  it("uses 1/2/5 steps", () => {
    expect(niceTicks({ min: 0, max: 10, count: 5 }).step).toBe(2);
    expect(niceTicks({ min: 0, max: 100, count: 4 }).step).toBe(50);
    expect(niceTicks({ min: 0, max: 7, count: 4 }).step).toBe(2);
  });

  it("handles fractional ranges without float noise", () => {
    const axis = niceTicks({ min: 0, max: 0.9, count: 3 });
    expect(axis.ticks).toEqual([0, 0.5, 1]);
    const fine = niceTicks({ min: 0, max: 0.3, count: 3 });
    expect(fine.ticks).toEqual([0, 0.1, 0.2, 0.3]);
  });

  it("expands a flat range so a constant series still has ticks", () => {
    const zero = niceTicks({ min: 0, max: 0 });
    expect(zero.domain.min).toBe(0);
    expect(zero.domain.max).toBeGreaterThan(0);
    const flat = niceTicks({ min: 100, max: 100 });
    expect(flat.domain.min).toBeLessThan(100);
    expect(flat.domain.max).toBeGreaterThan(100);
  });

  it("never produces fractional ticks in integer mode", () => {
    const axis = niceTicks({ min: 0, max: 1, count: 4, integer: true });
    expect(axis.ticks).toEqual([0, 1]);
    const wider = niceTicks({ min: 0, max: 7, count: 4, integer: true });
    for (const tick of wider.ticks) expect(Number.isInteger(tick)).toBe(true);
  });

  it("keeps negative values", () => {
    const axis = niceTicks({ min: -30, max: 70, count: 4 });
    expect(axis.domain.min).toBeLessThanOrEqual(-30);
    expect(axis.domain.max).toBeGreaterThanOrEqual(70);
    expect(axis.ticks).toContain(0);
  });

  it("copes with very large and very small magnitudes", () => {
    const big = niceTicks({ min: 0, max: 4_800_000_000, count: 4 });
    expect(big.domain.max).toBeGreaterThanOrEqual(4_800_000_000);
    expect(big.ticks.length).toBeLessThanOrEqual(8);
    const tiny = niceTicks({ min: 0.000_001, max: 0.000_009, count: 4 });
    expect(tiny.domain.max).toBeGreaterThanOrEqual(0.000_009);
    expect(new Set(tiny.ticks).size).toBe(tiny.ticks.length);
  });
});

describe("tickDecimals / formatTickNumber", () => {
  it("derives decimals from the step so labels stay distinct", () => {
    expect(tickDecimals({ step: 100 })).toBe(0);
    expect(tickDecimals({ step: 1 })).toBe(0);
    expect(tickDecimals({ step: 0.5 })).toBe(1);
    expect(tickDecimals({ step: 0.25 })).toBe(2);
    expect(tickDecimals({ step: 0.01 })).toBe(2);
  });

  it("formats small steps with decimals and large values compactly", () => {
    expect(formatTickNumber({ value: 0.5, step: 0.5 })).toBe("0.5");
    expect(formatTickNumber({ value: 150, step: 50 })).toBe("150");
    expect(formatTickNumber({ value: 12_500, step: 2500 })).toBe("12.5K");
    expect(formatTickNumber({ value: 3_000_000, step: 1_000_000 })).toBe("3M");
  });
});

const at = (y: number, mo: number, d: number, h = 0, mi = 0) =>
  new Date(y, mo - 1, d, h, mi).getTime();

describe("timeTicks", () => {
  it("returns nothing for an invalid window", () => {
    expect(timeTicks({ from: 10, to: 5 })).toEqual([]);
    expect(timeTicks({ from: Number.NaN, to: 5 })).toEqual([]);
  });

  it("returns one tick for a zero-width window", () => {
    const t = at(2026, 6, 15, 9, 30);
    expect(timeTicks({ from: t, to: t })).toEqual([{ t, label: "09:30" }]);
  });

  it("aligns hour ticks to round local times and respects maxTicks", () => {
    const ticks = timeTicks({
      from: at(2026, 6, 15, 8, 20),
      to: at(2026, 6, 15, 14, 10),
      maxTicks: 6,
    });
    expect(ticks.length).toBeLessThanOrEqual(6);
    expect(ticks.length).toBeGreaterThan(1);
    for (const tick of ticks) {
      expect(new Date(tick.t).getMinutes()).toBe(0);
      expect(tick.label).toMatch(/^\d\d:00$/);
    }
  });

  it("labels the date at midnight when a sub-day axis crosses it", () => {
    const ticks = timeTicks({
      from: at(2026, 6, 15, 18, 0),
      to: at(2026, 6, 16, 6, 0),
      maxTicks: 5,
    });
    expect(ticks.map((t) => t.label)).toContain("Jun 16");
  });

  it("uses dates for multi-day windows", () => {
    const ticks = timeTicks({
      from: at(2026, 6, 1, 3),
      to: at(2026, 6, 30, 3),
      maxTicks: 6,
    });
    expect(ticks.length).toBeLessThanOrEqual(6);
    for (const tick of ticks) expect(tick.label).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  });

  it("keeps ticks inside the window and strictly increasing", () => {
    const from = at(2026, 6, 15, 8, 20);
    const to = at(2026, 6, 15, 9, 5);
    const ticks = timeTicks({ from, to, maxTicks: 5 });
    for (const [i, tick] of ticks.entries()) {
      expect(tick.t).toBeGreaterThanOrEqual(from);
      expect(tick.t).toBeLessThanOrEqual(to);
      if (i > 0) expect(tick.t).toBeGreaterThan(ticks[i - 1].t);
    }
  });

  it("uses seconds for sub-minute windows", () => {
    const ticks = timeTicks({
      from: at(2026, 6, 15, 9, 0),
      to: at(2026, 6, 15, 9, 0) + 40_000,
      maxTicks: 5,
    });
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks[0].label).toMatch(/^\d\d:\d\d:\d\d$/);
  });
});

describe("dedupeTickLabels", () => {
  it("drops consecutive repeats, keeping the first", () => {
    const out = dedupeTickLabels([
      { label: "0", v: 0 },
      { label: "0", v: 0.2 },
      { label: "1", v: 1 },
      { label: "1", v: 1.2 },
    ]);
    expect(out.map((t) => t.v)).toEqual([0, 1]);
  });
});

describe("niceTicks ceiling", () => {
  it("never extends a percentage axis above 100", () => {
    const axis = niceTicks({ min: 99.2, max: 99.99, count: 3, ceiling: 100 });
    expect(axis.domain.max).toBeLessThanOrEqual(100);
    expect(Math.max(...axis.ticks)).toBeLessThanOrEqual(100);
  });

  it("ends exactly on the ceiling, with a gridline there", () => {
    const axis = niceTicks({ min: 90, max: 100, count: 4, ceiling: 100 });
    expect(axis.domain.max).toBe(100);
    expect(axis.ticks.at(-1)).toBe(100);
  });

  it("leaves the axis alone when the data stays below the ceiling", () => {
    const withCeiling = niceTicks({ min: 0, max: 40, count: 4, ceiling: 100 });
    expect(withCeiling).toEqual(niceTicks({ min: 0, max: 40, count: 4 }));
  });

  it("without a ceiling the axis rounds up to the next tick (the headroom the ceiling removes)", () => {
    expect(niceTicks({ min: 0, max: 99, count: 4 }).domain.max).toBe(100);
    expect(niceTicks({ min: 0, max: 85, count: 4 }).domain.max).toBe(100);
    expect(niceTicks({ min: 0, max: 85, count: 4, ceiling: 80 }).domain.max).toBe(80);
  });
});

describe("niceTicks in a unit", () => {
  const KIB = 1024;
  const cases: Array<{ unit: string; max: number; allowed: (step: number) => boolean }> = [
    ...[700, 5000, 300 * KIB, 7.3 * KIB ** 2, 900 * KIB ** 2, 3.2 * KIB ** 3].map((max) => ({
      unit: "bytes",
      max,
      allowed: (step: number) => {
        let scaled = step;
        while (scaled >= KIB) scaled /= KIB;
        return [1, 2, 5, 10, 20, 50, 100, 200, 500].includes(scaled);
      },
    })),
    ...[40, 90, 240, 1500, 5000].map((max) => ({
      unit: "s",
      max,
      allowed: (step: number) =>
        [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].includes(step),
    })),
    ...[40_000, 240_000, 1_500_000].map((max) => ({
      unit: "ms",
      max,
      allowed: (step: number) =>
        [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800].includes(step / 1000),
    })),
    ...[7, 73, 730].map((max) => ({
      unit: "count",
      max,
      allowed: (step: number) => [1, 2, 5].includes(step / 10 ** Math.floor(Math.log10(step))),
    })),
  ];
  for (const { unit, max, allowed } of cases) {
    it(`steps round for ${max} ${unit}`, () => {
      const { ticks, step } = niceTicks({ min: 0, max, unit });
      expect(allowed(step)).toBe(true);
      expect(ticks.length).toBeGreaterThanOrEqual(3);
      expect(ticks.length).toBeLessThanOrEqual(8);
      expect(ticks.at(-1)).toBeGreaterThanOrEqual(max);
    });
  }

  it("treats a rate like its base unit", () => {
    expect(niceTicks({ min: 0, max: 5000, unit: "bytes/s" })).toEqual(
      niceTicks({ min: 0, max: 5000, unit: "bytes" }),
    );
  });
});

describe("axisGutter", () => {
  it("makes room for the time zone under short values", () => {
    const zoneLabel = "GMT+5:30";
    const width = axisGutter({ labels: ["0", "5"], zoneLabel });
    // 10px text is at most 6px per character, plus the 6px beside the plot.
    expect(width).toBeGreaterThanOrEqual(zoneLabel.length * 5.5 + 6);
    expect(width).toBeGreaterThan(axisGutter({ labels: ["0", "5"], zoneLabel: "UTC" }));
  });
});
