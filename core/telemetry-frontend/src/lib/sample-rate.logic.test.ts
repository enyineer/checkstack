import { describe, expect, it } from "bun:test";
import { fractionToPercent, percentToFraction } from "./sample-rate.logic";

describe("sample rate conversion", () => {
  it("shows a fraction as a percentage without float noise", () => {
    expect(fractionToPercent(0.05)).toBe(5);
    expect(fractionToPercent(0.001)).toBe(0.1);
    expect(fractionToPercent(0.07)).toBe(7);
  });

  it("stores a percentage as a clamped fraction", () => {
    expect(percentToFraction(5)).toBe(0.05);
    expect(percentToFraction(0.1)).toBe(0.001);
    expect(percentToFraction(150)).toBe(1);
    expect(percentToFraction(-1)).toBe(0);
  });

  it("round-trips", () => {
    for (const fraction of [0, 0.01, 0.05, 0.333, 1]) {
      expect(percentToFraction(fractionToPercent(fraction))).toBe(fraction);
    }
  });
});
