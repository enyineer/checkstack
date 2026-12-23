import { describe, expect, test } from "bun:test";
import {
  describeBudgetBalance,
  describeBudgetRemaining,
  describeMeasures,
  describeObjective,
  sloIdentity,
  upstreamSystemLabel,
  classifyBudgetConsumption,
  classifyBurnRate,
  classifySloStatus,
  classifyStreak,
  consumedBarWidthPercent,
  formatDowntimeDuration,
  remainingBudgetPercent,
} from "./sloDisplay.logic";

describe("classifyBurnRate", () => {
  test("null/undefined is unknown", () => {
    expect(classifyBurnRate({ burnRate: null })).toBe("unknown");
    expect(classifyBurnRate({ burnRate: undefined })).toBe("unknown");
  });

  test("below 1 is good", () => {
    expect(classifyBurnRate({ burnRate: 0 })).toBe("good");
    expect(classifyBurnRate({ burnRate: 0.99 })).toBe("good");
  });

  test("exactly 1 is on-pace (warn), not good", () => {
    expect(classifyBurnRate({ burnRate: 1 })).toBe("warn");
  });

  test("boundary 1.5 stays warn; just above is bad", () => {
    expect(classifyBurnRate({ burnRate: 1.5 })).toBe("warn");
    expect(classifyBurnRate({ burnRate: 1.51 })).toBe("bad");
  });
});

describe("classifyBudgetConsumption", () => {
  const thresholds = { warningThreshold: 50, criticalThreshold: 80 };

  test("below warning is ok", () => {
    expect(
      classifyBudgetConsumption({ consumedPercent: 49.9, ...thresholds }),
    ).toBe("ok");
  });

  test("at the warning threshold flips to warning", () => {
    expect(
      classifyBudgetConsumption({ consumedPercent: 50, ...thresholds }),
    ).toBe("warning");
  });

  test("at the critical threshold flips to critical", () => {
    expect(
      classifyBudgetConsumption({ consumedPercent: 80, ...thresholds }),
    ).toBe("critical");
  });

  test("critical wins when thresholds overlap", () => {
    expect(
      classifyBudgetConsumption({
        consumedPercent: 60,
        warningThreshold: 60,
        criticalThreshold: 60,
      }),
    ).toBe("critical");
  });
});

describe("classifySloStatus", () => {
  const healthy = {
    isBreaching: false,
    hasOpenDowntime: false,
    errorBudgetRemainingPercent: 100,
  };

  test("breaching wins over every other signal", () => {
    expect(
      classifySloStatus({
        isBreaching: true,
        hasOpenDowntime: true,
        errorBudgetRemainingPercent: 0,
      }),
    ).toBe("breaching");
  });

  test("open downtime is degraded when not breaching", () => {
    expect(
      classifySloStatus({ ...healthy, hasOpenDowntime: true }),
    ).toBe("degraded");
  });

  test("budget at/under 20% remaining is at-risk", () => {
    expect(
      classifySloStatus({ ...healthy, errorBudgetRemainingPercent: 20 }),
    ).toBe("at-risk");
    expect(
      classifySloStatus({ ...healthy, errorBudgetRemainingPercent: 19.9 }),
    ).toBe("at-risk");
  });

  test("budget above 20% remaining is healthy", () => {
    expect(
      classifySloStatus({ ...healthy, errorBudgetRemainingPercent: 20.1 }),
    ).toBe("healthy");
    expect(classifySloStatus(healthy)).toBe("healthy");
  });
});

describe("remainingBudgetPercent", () => {
  test("complement of consumed", () => {
    expect(remainingBudgetPercent({ consumedPercent: 30 })).toBe(70);
  });

  test("clamps over-consumption to zero", () => {
    expect(remainingBudgetPercent({ consumedPercent: 130 })).toBe(0);
  });
});

describe("consumedBarWidthPercent", () => {
  test("passes through in-range values", () => {
    expect(consumedBarWidthPercent({ consumedPercent: 42 })).toBe(42);
  });

  test("caps the width at 100", () => {
    expect(consumedBarWidthPercent({ consumedPercent: 250 })).toBe(100);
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
  test("describes the objective in words", () => {
    expect(describeObjective({ target: 99.9, windowDays: 30 })).toBe("99.9% over 30 days");
    expect(describeObjective({ target: 99, windowDays: 1 })).toBe("99% over 1 day");
  });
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

describe("error budget wording", () => {
  test("remaining budget is never negative", () => {
    expect(describeBudgetRemaining({ remainingMinutes: -71.8 })).toEqual({ value: "0", note: "Budget used up" });
    expect(describeBudgetRemaining({ remainingMinutes: 12 })).toEqual({ value: "12.0" });
  });
  test("the balance says over budget instead of a negative number", () => {
    expect(describeBudgetBalance({ remainingMinutes: -71.84 })).toBe("Over budget by 71.8 min");
    expect(describeBudgetBalance({ remainingMinutes: 12 })).toBe("12.0 min left");
  });
  test("an unknown upstream system is a plain phrase", () => {
    expect(upstreamSystemLabel({ name: null })).not.toMatch(/unknown/i);
    expect(upstreamSystemLabel({ name: "db" })).toBe("db");
  });
});
