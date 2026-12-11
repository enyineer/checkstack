import { describe, expect, it } from "bun:test";

import {
  amountIn,
  displayUnit,
  durationBoundsError,
  editableUnitOf,
  editableUnits,
  msFromStored,
  presetOptions,
  storedFromInput,
} from "./DurationInput.logic";

describe("DurationInput logic", () => {
  it("accepts only an editable unit as a unit choice (an empty select value is ignored)", () => {
    expect(editableUnitOf({ value: "min", storedAs: "s" })).toBe("min");
    expect(editableUnitOf({ value: "", storedAs: "s" })).toBeUndefined();
    expect(editableUnitOf({ value: "ms", storedAs: "s" })).toBeUndefined();
    expect(editableUnitOf({ value: "h", storedAs: "object" })).toBe("h");
  });

  it("offers units from the stored unit upwards", () => {
    expect(editableUnits({ storedAs: "ms" })).toEqual(["ms", "s", "min", "h", "d"]);
    expect(editableUnits({ storedAs: "s" })).toEqual(["s", "min", "h", "d"]);
    expect(editableUnits({ storedAs: "object" })).toEqual(["s", "min", "h"]);
  });

  it("shows a stored value in its largest whole unit", () => {
    expect(displayUnit({ ms: 60_000, storedAs: "ms" })).toBe("min");
    expect(displayUnit({ ms: 90_000, storedAs: "ms" })).toBe("s");
    expect(displayUnit({ ms: 1500, storedAs: "ms" })).toBe("ms");
    expect(displayUnit({ ms: undefined, storedAs: "s" })).toBe("s");
    expect(displayUnit({ ms: 2 * 86_400_000, storedAs: "object" })).toBe("h");
  });

  it("converts typed amounts to the stored shape without migrating data", () => {
    expect(storedFromInput({ amount: 5, unit: "min", storedAs: "ms" })).toBe(300_000);
    expect(storedFromInput({ amount: 2, unit: "h", storedAs: "s" })).toBe(7200);
    expect(storedFromInput({ amount: 5, unit: "min", storedAs: "object" })).toEqual({ minutes: 5 });
    expect(storedFromInput({ amount: undefined, unit: "s", storedAs: "ms" })).toBeUndefined();
  });

  it("reads stored values back as milliseconds", () => {
    expect(msFromStored({ value: 30, storedAs: "s" })).toBe(30_000);
    expect(msFromStored({ value: { hours: 1 }, storedAs: "object" })).toBe(3_600_000);
    expect(amountIn({ ms: 90_000, unit: "min" })).toBe(1.5);
  });

  it("words bounds problems for people", () => {
    expect(durationBoundsError({ ms: 1000, min: "5s" })).toBe("Must be at least 5 seconds.");
    expect(durationBoundsError({ ms: 2 * 3_600_000, max: "1h" })).toBe("Must be at most 1 hour.");
    expect(durationBoundsError({ ms: 10_000, min: "5s", max: "1h" })).toBeUndefined();
    expect(durationBoundsError({ ms: undefined, min: "5s" })).toBeUndefined();
  });

  it("turns preset literals into buttons and skips invalid ones", () => {
    expect(presetOptions({ presets: ["30s", "5min", "nope"] })).toEqual([
      { literal: "30s", ms: 30_000, label: "30s" },
      { literal: "5min", ms: 300_000, label: "5m" },
    ]);
  });
});
