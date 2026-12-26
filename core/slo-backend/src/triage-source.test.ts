import { describe, expect, test } from "bun:test";
import type { SloObjective, SloStatus } from "@checkstack/slo-common";
import { createSloTriageSource, deriveSloTriageDrafts } from "./triage-source";

const objective: SloObjective = {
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

const status = (overrides: Partial<SloStatus>): SloStatus => ({
  objectiveId: "obj-1",
  systemId: "sys-a",
  target: 99.9,
  windowDays: 30,
  healthCheckConfigurationId: null,
  healthCheckConfigurationName: null,
  currentAvailability: 99.95,
  strictAvailability: 99.95,
  errorBudgetTotalMinutes: 100,
  errorBudgetConsumedMinutes: 10,
  errorBudgetConsumedStrictMinutes: 10,
  errorBudgetRemainingMinutes: 90,
  errorBudgetRemainingPercent: 90,
  burnRate: 0.1,
  dependencyExclusion: "strict",
  isBreaching: false,
  hasOpenDowntime: false,
  attribution: [],
  ...overrides,
});

describe("deriveSloTriageDrafts", () => {
  test("a breaching objective is an error keyed and gated on the objective", () => {
    const [draft] = deriveSloTriageDrafts({
      rows: [{ objective, status: status({ isBreaching: true, currentAvailability: 99.5 }) }],
    });
    expect(draft).toMatchObject({
      systemId: "sys-a",
      dedupeKey: "obj-1",
      gateResourceId: "obj-1",
      kind: "slo.slo",
      severity: "error",
      status: "degraded",
      title: "SLO missed",
      detail: "Up 99.5% of the last 30 days, target 99.9%",
      accessRule: "slo.slo.read",
    });
  });

  test("at risk is a warning; a healthy objective is no issue", () => {
    const drafts = deriveSloTriageDrafts({
      rows: [
        { objective, status: status({ errorBudgetRemainingPercent: 10 }) },
        { objective: { ...objective, id: "obj-2" }, status: status({}) },
      ],
    });
    expect(drafts.map((d) => [d.dedupeKey, d.severity, d.title])).toEqual([
      ["obj-1", "warn", "SLO at risk"],
    ]);
  });
});

describe("createSloTriageSource", () => {
  test("reads every objective and computes its status", async () => {
    const source = createSloTriageSource({
      service: { listObjectives: async () => [objective] },
      engine: { computeStatus: async () => status({ isBreaching: true, currentAvailability: 99.5 }) },
    });
    expect(source.id).toBe("slo.issues");
    expect((await source.readAll()).map((d) => d.dedupeKey)).toEqual([
      "obj-1",
    ]);
  });
});
