import { describe, expect, it, test } from "bun:test";
import {
  clampRecoverySeconds,
  describeAutomaticRecovery,
  pickedIds,
  runCountError,
  satellitePickerName,
  thresholdCountsValid,
} from "./assignment-editor.logic";

describe("run counts", () => {
  test("reports a count outside the schema bounds", () => {
    expect(runCountError({ value: 2, min: 3, max: 100 })).toBe("Must be at least 3.");
    expect(runCountError({ value: 101, min: 3, max: 100 })).toBe("Must be at most 100.");
    expect(runCountError({ value: 10, min: 3, max: 100 })).toBeUndefined();
  });

  test("validates a whole threshold configuration", () => {
    expect(
      thresholdCountsValid({
        thresholds: { mode: "window", windowSize: 2, degraded: { minFailureCount: 1 }, unhealthy: { minFailureCount: 2 } },
      }),
    ).toBe(false);
    expect(
      thresholdCountsValid({
        thresholds: { mode: "consecutive", degraded: { minFailureCount: 0 }, unhealthy: { minFailureCount: 5 } },
      }),
    ).toBe(false);
    // More failed runs than the window holds can never happen.
    expect(
      thresholdCountsValid({
        thresholds: { mode: "window", windowSize: 5, degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 6 } },
      }),
    ).toBe(false);
    expect(
      thresholdCountsValid({
        thresholds: { mode: "consecutive", degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 5 } },
      }),
    ).toBe(true);
  });
});

describe("recovery time helpers", () => {
  test("a recovery time is clamped to whole seconds in 1 minute .. 24 hours", () => {
    expect(clampRecoverySeconds({ seconds: 0 })).toBe(60);
    expect(clampRecoverySeconds({ seconds: 900.4 })).toBe(900);
    expect(clampRecoverySeconds({ seconds: 300_000 })).toBe(86_400);
  });

  test("Automatic is about two runs, between 2 and 30 minutes", () => {
    expect(describeAutomaticRecovery({ intervalSeconds: 30 }).seconds).toBe(120);
    expect(describeAutomaticRecovery({ intervalSeconds: 300 }).seconds).toBe(600);
    expect(describeAutomaticRecovery({ intervalSeconds: 3600 }).seconds).toBe(1800);
  });
});

describe("pickedIds", () => {
  it("turns a picker value into an id list", () => {
    expect(pickedIds(undefined)).toEqual([]);
    expect(pickedIds("a")).toEqual(["a"]);
    expect(pickedIds(["a", "b"])).toEqual(["a", "b"]);
  });
});

describe("satellitePickerName", () => {
  it("shows the region and an offline marker", () => {
    expect(satellitePickerName({ name: "eu-1" })).toBe("eu-1");
    expect(satellitePickerName({ name: "eu-1", region: "Frankfurt", status: "online" })).toBe(
      "eu-1 (Frankfurt)",
    );
    expect(satellitePickerName({ name: "eu-1", region: "Frankfurt", status: "offline" })).toBe(
      "eu-1 (Frankfurt, offline)",
    );
  });
});
