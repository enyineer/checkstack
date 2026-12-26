import { describe, expect, it } from "bun:test";

import {
  bestDurationUnit,
  formatDuration,
  msToStoredDuration,
  parseDurationLiteral,
  storedDurationToMs,
} from "./duration";

describe("duration literals", () => {
  it("parses every unit", () => {
    expect(parseDurationLiteral("500ms")).toBe(500);
    expect(parseDurationLiteral("30s")).toBe(30_000);
    expect(parseDurationLiteral("5m")).toBe(300_000);
    expect(parseDurationLiteral("5min")).toBe(300_000);
    expect(parseDurationLiteral("1h")).toBe(3_600_000);
    expect(parseDurationLiteral("7d")).toBe(604_800_000);
    expect(parseDurationLiteral("1.5h")).toBe(5_400_000);
  });

  it("returns undefined for anything else", () => {
    expect(parseDurationLiteral("5 minutes")).toBeUndefined();
    expect(parseDurationLiteral("")).toBeUndefined();
    expect(parseDurationLiteral("-1s")).toBeUndefined();
  });
});

describe("stored durations", () => {
  it("reads numbers in their unit and the object form", () => {
    expect(storedDurationToMs({ value: 30, storedAs: "s" })).toBe(30_000);
    expect(storedDurationToMs({ value: 2, storedAs: "d" })).toBe(172_800_000);
    expect(storedDurationToMs({ value: { minutes: 5 }, storedAs: "object" })).toBe(300_000);
    expect(storedDurationToMs({ value: undefined, storedAs: "ms" })).toBeUndefined();
    expect(storedDurationToMs({ value: "x", storedAs: "ms" })).toBeUndefined();
  });

  it("writes milliseconds back in the storage form", () => {
    expect(msToStoredDuration({ ms: 90_000, storedAs: "s" })).toBe(90);
    expect(msToStoredDuration({ ms: 1500, storedAs: "ms" })).toBe(1500);
    expect(msToStoredDuration({ ms: 3_600_000, storedAs: "object" })).toEqual({ hours: 1 });
    expect(msToStoredDuration({ ms: 120_000, storedAs: "object" })).toEqual({ minutes: 2 });
    expect(msToStoredDuration({ ms: 45_000, storedAs: "object" })).toEqual({ seconds: 45 });
    expect(msToStoredDuration({ ms: -5, storedAs: "s" })).toBe(0);
  });

  it("round-trips every unit without loss", () => {
    for (const storedAs of ["ms", "s", "min", "h", "d"] as const) {
      const ms = storedDurationToMs({ value: 7, storedAs });
      expect(msToStoredDuration({ ms: ms ?? 0, storedAs })).toBe(7);
    }
  });
});

describe("display", () => {
  it("picks the largest whole unit", () => {
    expect(bestDurationUnit({ ms: 3_600_000 })).toBe("h");
    expect(bestDurationUnit({ ms: 90_000 })).toBe("s");
    expect(bestDurationUnit({ ms: 1500 })).toBe("ms");
    expect(bestDurationUnit({ ms: 0, smallest: "s" })).toBe("s");
    expect(bestDurationUnit({ ms: 1500, smallest: "s" })).toBe("s");
  });

  it("formats durations in plain words", () => {
    expect(formatDuration({ ms: 3_600_000 })).toBe("1 hour");
    expect(formatDuration({ ms: 300_000 })).toBe("5 minutes");
    expect(formatDuration({ ms: 90_000 })).toBe("1 min 30 s");
    expect(formatDuration({ ms: 500 })).toBe("500 milliseconds");
    expect(formatDuration({ ms: 0 })).toBe("0 seconds");
  });

  it("writes the compact style for tables and badges", () => {
    const compact = (ms: number) => formatDuration({ ms, style: "compact" });
    expect(compact(7_500_000)).toBe("2 h 5 min");
    expect(compact(90_000)).toBe("1 min 30 s");
    expect(compact(30_000)).toBe("30 s");
    expect(compact(500)).toBe("500 ms");
    expect(compact(0)).toBe("0 s");
    expect(compact(-90_000)).toBe("-1 min 30 s");
    expect(compact(Number.NaN)).toBe("");
    expect(compact(93_784_000)).toBe("1 day 2 h");
  });

  it("drops units below `smallest`", () => {
    expect(formatDuration({ ms: 45_000, style: "compact", smallest: "min" })).toBe("<1 min");
    expect(formatDuration({ ms: 45_000, smallest: "min" })).toBe("under 1 minute");
    expect(formatDuration({ ms: 0, style: "compact", smallest: "min" })).toBe("0 min");
    expect(formatDuration({ ms: 5_430_000, style: "compact", smallest: "min" })).toBe("1 h 30 min");
    expect(formatDuration({ ms: 5_400_000, smallest: "min" })).toBe("1 h 30 min");
    expect(formatDuration({ ms: 3_630_000, smallest: "min" })).toBe("1 hour");
  });

  it("limits the parts", () => {
    expect(formatDuration({ ms: 5_400_000, style: "compact", maxParts: 1 })).toBe("1 h");
    expect(formatDuration({ ms: 5_400_000, maxParts: 1 })).toBe("1 hour");
  });

  it("shows measured durations with sub-second precision", () => {
    const measured = (ms: number) =>
      formatDuration({ ms, style: "compact", fractional: true });
    expect(measured(312.4)).toBe("312 ms");
    expect(measured(1_449)).toBe("1.4 s");
    expect(measured(59_999)).toBe("59.9 s");
    expect(measured(90_000)).toBe("1 min 30 s");
    expect(formatDuration({ ms: 1_449, fractional: true })).toBe("1.4 s");
  });
});
