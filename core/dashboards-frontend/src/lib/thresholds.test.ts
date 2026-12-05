import { describe, expect, it } from "bun:test";
import { ThresholdsSchema, pickThresholdColor } from "./thresholds";

const thresholds = ThresholdsSchema.parse({
  mode: "absolute",
  base: "ok",
  steps: [
    { value: 90, color: "down" },
    { value: 70, color: "warn" },
  ],
});

describe("pickThresholdColor", () => {
  it("uses the base below the first step and the highest crossed step above", () => {
    expect(pickThresholdColor({ value: 10, thresholds })).toBe("ok");
    expect(pickThresholdColor({ value: 70, thresholds })).toBe("warn");
    expect(pickThresholdColor({ value: 95, thresholds })).toBe("down");
  });

  it("is off for mode none and for missing values", () => {
    expect(
      pickThresholdColor({ value: 95, thresholds: { ...thresholds, mode: "none" } }),
    ).toBeUndefined();
    expect(pickThresholdColor({ value: null, thresholds })).toBeUndefined();
  });
});
