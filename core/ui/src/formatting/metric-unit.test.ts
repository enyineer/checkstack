import { describe, expect, it } from "bun:test";
import { formatMetricUnitValue, NO_VALUE } from "./metric-unit";

const f = (value: number | null | undefined, unit?: string) =>
  formatMetricUnitValue({ value, unit });

describe("formatMetricUnitValue", () => {
  it("renders gaps as an en dash, never zero", () => {
    expect(f(null, "ms")).toBe(NO_VALUE);
    expect(f(undefined)).toBe(NO_VALUE);
    expect(f(Number.NaN, "%")).toBe(NO_VALUE);
    expect(f(Number.POSITIVE_INFINITY)).toBe(NO_VALUE);
  });

  it("scales milliseconds into readable magnitudes", () => {
    expect(f(0, "ms")).toBe("0 ms");
    expect(f(0.25, "ms")).toBe("250 µs");
    expect(f(150, "ms")).toBe("150 ms");
    expect(f(12.34, "ms")).toBe("12.3 ms");
    expect(f(1250, "ms")).toBe("1.25 s");
    expect(f(25_000, "ms")).toBe("25 s");
    expect(f(90_000, "ms")).toBe("1.5 min");
    expect(f(7_200_000, "ms")).toBe("2 h");
    expect(f(172_800_000, "ms")).toBe("2 days");
  });

  it("treats seconds like scaled milliseconds", () => {
    expect(f(0.5, "s")).toBe("500 ms");
    expect(f(30, "s")).toBe("30 s");
    expect(f(120, "s")).toBe("2 min");
  });

  it("scales bytes in 1024 steps and keeps the sign", () => {
    expect(f(512, "bytes")).toBe("512 B");
    expect(f(1536, "bytes")).toBe("1.5 KB");
    expect(f(3_221_225_472, "bytes")).toBe("3 GB");
    expect(f(-2048, "B")).toBe("-2 KB");
  });

  it("keeps magnitude-proportionate decimals for percentages", () => {
    expect(f(0.9666, "%")).toBe("0.97%");
    expect(f(99.95, "%")).toBe("99.95%");
    expect(f(99.999, "%")).toBe("99.99%");
    expect(f(100, "%")).toBe("100%");
    expect(f(0, "%")).toBe("0%");
  });

  it("appends other units, spacing words and gluing symbols", () => {
    expect(f(512, "MB")).toBe("512 MB");
    expect(f(5, "days")).toBe("5 days");
    expect(f(30, "/min")).toBe("30/min");
    expect(f(12.34)).toBe("12.3");
  });

  it("drops dimensionless and annotation units", () => {
    expect(f(42, "1")).toBe("42");
    expect(f(7, "{request}")).toBe("7");
    expect(f(1500, "By")).toBe("1.46 KB");
  });

  it("compacts large unit-less and symbol-unit counts", () => {
    expect(f(9999)).toBe("9999");
    expect(f(12_500)).toBe("12.5K");
    expect(f(3_400_000, "/min")).toBe("3.4M/min");
    expect(f(1_200_000_000)).toBe("1.2B");
  });

  it("handles very small and negative values", () => {
    expect(f(0.004)).toBe("0");
    expect(f(-0.5)).toBe("-0.5");
    expect(f(-1250, "ms")).toBe("-1.25 s");
  });
});
