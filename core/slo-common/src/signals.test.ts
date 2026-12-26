import { describe, expect, test } from "bun:test";
import {
  deriveSloSignal,
  SLO_SIGNAL_SOURCE_ID,
  type SloSignalRow,
} from "./signals";
import { SLO_AT_RISK_BUDGET_PERCENT } from "./status-kind";
import type { SloObjective, SloStatus } from "./schemas";

const baseObjective: SloObjective = {
  id: "obj-1",
  systemId: "sys-a",
  healthCheckConfigurationId: null,
  target: 99.9,
  windowDays: 30,
  dependencyExclusion: "strict",
  excludedDependencyIds: [],
  excludeMaintenanceWindows: false,
  burnRateThresholds: {
    warningPercent: 50,
    criticalPercent: 80,
    fastBurnMultiplier: 5,
  },
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

const baseStatus: SloStatus = {
  objectiveId: "obj-1",
  systemId: "sys-a",
  target: 99.9,
  windowDays: 30,
  healthCheckConfigurationId: null,
  healthCheckConfigurationName: null,
  currentAvailability: 100,
  strictAvailability: 100,
  errorBudgetTotalMinutes: 100,
  errorBudgetConsumedMinutes: 0,
  errorBudgetConsumedStrictMinutes: 0,
  errorBudgetRemainingMinutes: 100,
  errorBudgetRemainingPercent: 100,
  burnRate: 0,
  dependencyExclusion: "strict",
  isBreaching: false,
  hasOpenDowntime: false,
  attribution: [],
};

function row({
  objective,
  status,
}: {
  objective?: Partial<SloObjective>;
  status?: Partial<SloStatus>;
}): SloSignalRow {
  return {
    objective: { ...baseObjective, ...objective },
    status: { ...baseStatus, ...status },
  };
}

describe("deriveSloSignal", () => {
  test("a missed SLO is an error that makes the system Degraded, never Down", () => {
    const signal = deriveSloSignal(
      row({
        objective: { id: "obj-1", target: 99.9, windowDays: 30 },
        status: { isBreaching: true, currentAvailability: 99.5, errorBudgetRemainingPercent: -5 },
      }),
    );

    expect(signal).toEqual({
      source: SLO_SIGNAL_SOURCE_ID,
      tone: "error",
      status: "degraded",
      label: "SLO missed",
      detail: "Up 99.5% of the last 30 days, target 99.9%",
      href: "/slos/obj-1",
      accessRule: expect.objectContaining({ id: "slo.read" }),
      iconName: "Target",
    });
  });

  test("emits a warn signal for an objective with open downtime (degraded)", () => {
    const signal = deriveSloSignal(
      row({ status: { hasOpenDowntime: true, errorBudgetRemainingPercent: 80 } }),
    );

    expect(signal?.tone).toBe("warn");
    expect(signal?.label).toBe("Losing time now");
  });

  test("emits a warn signal when the budget is at or below the at-risk threshold", () => {
    const signal = deriveSloSignal(
      row({ status: { errorBudgetRemainingPercent: SLO_AT_RISK_BUDGET_PERCENT } }),
    );

    expect(signal?.tone).toBe("warn");
    expect(signal?.label).toBe("SLO at risk");
  });

  test("breaching takes precedence over open downtime and at-risk budget", () => {
    const signal = deriveSloSignal(
      row({
        status: {
          isBreaching: true,
          hasOpenDowntime: true,
          errorBudgetRemainingPercent: 5,
        },
      }),
    );

    expect(signal?.label).toBe("SLO missed");
  });

  test("emits nothing for a healthy objective", () => {
    expect(
      deriveSloSignal(row({ status: { errorBudgetRemainingPercent: 95 } })),
    ).toBeNull();
  });
});
