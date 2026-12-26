import { describe, expect, it } from "bun:test";
import type { SloObjective, SloStatus } from "@checkstack/slo-common";
import { buildSloFailing } from "./system-hub";

function entry(
  id: string,
  status: Partial<SloStatus>,
): { objective: SloObjective; status: SloStatus } {
  return {
    objective: {
      id,
      systemId: "sys-1",
      healthCheckConfigurationId: null,
      target: 99.9,
      windowDays: 30,
      dependencyExclusion: "none",
      excludeMaintenanceWindows: false,
      burnRateThresholds: undefined,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as unknown as SloObjective,
    status: {
      objectiveId: id,
      systemId: "sys-1",
      target: 99.9,
      windowDays: 30,
      currentAvailability: 99.95,
      hasOpenDowntime: false,
      healthCheckConfigurationId: null,
      healthCheckConfigurationName: null,
      isBreaching: false,
      errorBudgetRemainingPercent: 80,
      ...status,
    } as SloStatus,
  };
}

describe("buildSloFailing", () => {
  it("lists every SLO with a problem as Degraded, never Down, the missed one first", () => {
    const items = buildSloFailing({
      objectives: [
        entry("ok", {}),
        entry("risk", {
          errorBudgetRemainingPercent: 12.4,
          healthCheckConfigurationId: "c1",
          healthCheckConfigurationName: "API",
        }),
        entry("breach", {
          isBreaching: true,
          currentAvailability: 99.5,
          errorBudgetRemainingPercent: -5,
        }),
      ],
    });
    expect(items.map((item) => [item.id, item.status])).toEqual([
      ["breach", "degraded"],
      ["risk", "degraded"],
    ]);
    expect(items[0]).toMatchObject({
      kind: "slo",
      sourceId: "slo",
      name: "99.9% over 30 days",
      lastResult: "SLO missed: up 99.5% of the last 30 days, target 99.9%",
      href: "/slos/breach",
    });
    expect(items[1]?.name).toBe("99.9% over 30 days (API)");
    expect(items[1]?.lastResult).toBe("SLO at risk: 12% of the allowed downtime left, target 99.9% over 30 days, measured by API");
  });
});
