import { describe, expect, test } from "bun:test";
import {
  classifyStreak,
  dependencyLabel,
  describeMeasures,
  downtimeLeftStatus,
  formatDowntimeDuration,
  formatDowntimeMinutes,
  paceTone,
  sloIdentity,
} from "./sloDisplay.logic";

describe("paceTone", () => {
  test("fine up to the allowed pace, critical from the SLO's own setting", () => {
    const tone = (burnRate: number | null) => paceTone({ burnRate, fastBurnMultiplier: 5 });
    expect(tone(null)).toBe("neutral");
    expect(tone(0)).toBe("success");
    expect(tone(1)).toBe("success");
    // The words say "Within pace" here, so the color must agree.
    expect(tone(1.04)).toBe("success");
    expect(tone(1.1)).toBe("warning");
    expect(tone(5)).toBe("danger");
  });
});

describe("downtimeLeftStatus", () => {
  const status = (kind: "up" | "degraded" | "down" | "nodata", remainingPercent: number | null) =>
    downtimeLeftStatus({ kind, remainingPercent, warningPercent: 50, criticalPercent: 80 });
  test("follows the SLO's own thresholds", () => {
    expect(status("up", 51)).toBe("up");
    expect(status("up", 50)).toBe("degraded");
    expect(status("degraded", 20)).toBe("down");
  });
  test("is never better than the SLO itself", () => {
    expect(status("down", 90)).toBe("down");
    expect(status("degraded", 90)).toBe("degraded");
    expect(status("nodata", null)).toBe("nodata");
  });
});

describe("classifyStreak", () => {
  test("under 7 days is cold", () => {
    expect(classifyStreak({ currentStreak: 0 })).toBe("cold");
    expect(classifyStreak({ currentStreak: 6 })).toBe("cold");
  });

  test("inclusive boundaries at 7 / 30 / 90", () => {
    expect(classifyStreak({ currentStreak: 7 })).toBe("warm");
    expect(classifyStreak({ currentStreak: 29 })).toBe("warm");
    expect(classifyStreak({ currentStreak: 30 })).toBe("hot");
    expect(classifyStreak({ currentStreak: 89 })).toBe("hot");
    expect(classifyStreak({ currentStreak: 90 })).toBe("blazing");
  });
});

describe("formatDowntimeDuration", () => {
  test("missing or zero duration yields no label", () => {
    expect(formatDowntimeDuration({ durationSeconds: null })).toBeUndefined();
    expect(
      formatDowntimeDuration({ durationSeconds: undefined }),
    ).toBeUndefined();
    expect(formatDowntimeDuration({ durationSeconds: 0 })).toBeUndefined();
  });

  test("under an hour renders whole minutes in the shared compact style", () => {
    expect(formatDowntimeDuration({ durationSeconds: 30 })).toBe("<1 min");
    expect(formatDowntimeDuration({ durationSeconds: 90 })).toBe("1 min");
    expect(formatDowntimeDuration({ durationSeconds: 59 * 60 })).toBe("59 min");
  });

  test("an hour or more renders h/m", () => {
    expect(formatDowntimeDuration({ durationSeconds: 60 * 60 })).toBe("1 h");
    expect(formatDowntimeDuration({ durationSeconds: 90 * 60 })).toBe("1 h 30 min");
    expect(formatDowntimeDuration({ durationSeconds: 125 * 60 })).toBe("2 h 5 min");
  });
});

describe("SLO identity", () => {
  test("names the measured check or the overall availability", () => {
    expect(describeMeasures({ healthCheckConfigurationId: null, checkName: undefined })).toBe("Overall availability");
    expect(describeMeasures({ healthCheckConfigurationId: "x", checkName: "Orders MySQL" })).toBe("Orders MySQL");
    expect(describeMeasures({ healthCheckConfigurationId: "x", checkName: undefined })).toBe("One health check");
  });
  test("builds a readable identity without ids", () => {
    expect(
      sloIdentity({ systemName: "checkout-api", measures: "Orders MySQL", target: 99.9, windowDays: 30 }),
    ).toBe("checkout-api: Orders MySQL, 99.9% over 30 days");
    expect(
      sloIdentity({ systemName: "checkout-api", measures: "Overall availability", target: 99.9, windowDays: 30 }),
    ).toBe("checkout-api, 99.9% over 30 days");
  });
});

describe("downtime wording", () => {
  test("minutes are never negative", () => {
    expect(formatDowntimeMinutes({ minutes: -71.8 })).toBe("0 min");
    expect(formatDowntimeMinutes({ minutes: 43.2 })).toBe("43 min");
  });
  test("a dependency has its name, and without one a plain phrase instead of its id", () => {
    const systemNames = new Map([["db", "Orders DB"]]);
    expect(dependencyLabel({ systemId: "db", systemNames })).toBe("Orders DB");
    for (const systemId of ["7e1c0c2a", null]) {
      expect(dependencyLabel({ systemId, systemNames })).toBe(
        "A dependency that was deleted or that you cannot see",
      );
    }
  });
});
