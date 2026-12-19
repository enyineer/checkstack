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
      healthCheckConfigurationName: null,
      isBreaching: false,
      errorBudgetRemainingPercent: 80,
      ...status,
    } as SloStatus,
  };
}

describe("buildSloFailing", () => {
  it("lists breaching as down and at-risk as degraded, skipping healthy", () => {
    const items = buildSloFailing({
      objectives: [
        entry("ok", {}),
        entry("breach", { isBreaching: true, errorBudgetRemainingPercent: -5 }),
        entry("risk", {
          errorBudgetRemainingPercent: 12.4,
          healthCheckConfigurationName: "API",
        }),
      ],
    });
    expect(items.map((item) => [item.id, item.status])).toEqual([
      ["breach", "down"],
      ["risk", "degraded"],
    ]);
    expect(items[0]).toMatchObject({
      kind: "slo",
      sourceId: "slo",
      name: "99.9% over 30 days (all checks)",
      lastResult: "Breaching: 0% of the error budget left",
      href: "/slos/breach",
    });
    expect(items[1]?.name).toBe("99.9% over 30 days (API)");
    expect(items[1]?.lastResult).toBe("At risk: 12% of the error budget left");
  });
});
