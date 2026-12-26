import { describe, expect, it } from "bun:test";
import {
  parseStoredReduceMotion,
  resolveIsLowPower,
} from "./PerformanceProvider.logic";

describe("parseStoredReduceMotion", () => {
  it("parses the explicit values", () => {
    expect(parseStoredReduceMotion({ value: "true" })).toBe(true);
    expect(parseStoredReduceMotion({ value: "false" })).toBe(false);
  });

  it("returns undefined when nothing or something malformed is stored", () => {
    expect(parseStoredReduceMotion({ value: null })).toBeUndefined();
    expect(parseStoredReduceMotion({ value: undefined })).toBeUndefined();
    expect(parseStoredReduceMotion({ value: "yes" })).toBeUndefined();
  });
});

describe("resolveIsLowPower", () => {
  it("is off only when both the preference and the OS setting are off", () => {
    expect(
      resolveIsLowPower({ reduceMotion: false, prefersReducedMotion: false }),
    ).toBe(false);
  });

  it("is on when the user turned on reduce motion", () => {
    expect(
      resolveIsLowPower({ reduceMotion: true, prefersReducedMotion: false }),
    ).toBe(true);
  });

  it("is on when the OS asks for reduced motion, whatever the preference", () => {
    expect(
      resolveIsLowPower({ reduceMotion: false, prefersReducedMotion: true }),
    ).toBe(true);
    expect(
      resolveIsLowPower({ reduceMotion: true, prefersReducedMotion: true }),
    ).toBe(true);
  });
});
