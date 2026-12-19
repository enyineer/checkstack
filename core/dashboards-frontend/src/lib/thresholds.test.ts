import { describe, expect, it } from "bun:test";
import {
  THRESHOLD_CSS,
  THRESHOLD_LABELS,
  ThresholdsSchema,
  pickThresholdColor,
  segmentedBarFill,
  thresholdBands,
} from "./thresholds";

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

describe("threshold colours", () => {
  it("render on the Porcelain status scale, never a blue or brand hue", () => {
    expect(THRESHOLD_CSS.ok).toBe("hsl(var(--status-up))");
    expect(THRESHOLD_CSS.warn).toBe("hsl(var(--status-degraded))");
    expect(THRESHOLD_CSS.down).toBe("hsl(var(--status-down))");
    expect(THRESHOLD_CSS.info).toBe("hsl(var(--status-neutral))");
    expect(THRESHOLD_CSS.primary).toBe("hsl(var(--foreground))");
  });

  it("are labelled by status", () => {
    expect(THRESHOLD_LABELS).toEqual({
      ok: "Up",
      warn: "Degraded",
      down: "Down",
      info: "Neutral",
      primary: "Ink",
      muted: "Muted",
    });
  });
});

describe("thresholdBands", () => {
  it("splits min..max at each step, base first", () => {
    expect(thresholdBands({ thresholds, min: 0, max: 100 })).toEqual([
      { from: 0, to: 0.7, color: "ok" },
      { from: 0.7, to: 0.9, color: "warn" },
      { from: 0.9, to: 1, color: "down" },
    ]);
  });

  it("is empty when thresholds are off or the range is empty", () => {
    expect(
      thresholdBands({ thresholds: { ...thresholds, mode: "none" }, min: 0, max: 100 }),
    ).toEqual([]);
    expect(thresholdBands({ thresholds, min: 5, max: 5 })).toEqual([]);
  });
});

describe("segmentedBarFill", () => {
  it("fills crossed bands as flat segments up to the value", () => {
    expect(
      segmentedBarFill({ fraction: 0.8, thresholds, min: 0, max: 100, fallback: "x" }),
    ).toEqual([
      { from: 0, to: 0.7, color: THRESHOLD_CSS.ok },
      { from: 0.7, to: 0.8, color: THRESHOLD_CSS.warn },
    ]);
  });

  it("uses one solid fallback segment without thresholds", () => {
    expect(
      segmentedBarFill({
        fraction: 0.5,
        thresholds: { ...thresholds, mode: "none" },
        min: 0,
        max: 100,
        fallback: "hsl(var(--chart-1))",
      }),
    ).toEqual([{ from: 0, to: 0.5, color: "hsl(var(--chart-1))" }]);
  });

  it("is empty for an empty bar", () => {
    expect(
      segmentedBarFill({ fraction: 0, thresholds, min: 0, max: 100, fallback: "x" }),
    ).toEqual([]);
  });
});
