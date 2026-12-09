import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { createRouter } from "./router";

/**
 * Private systems propagate to SLO detail reads: an objective of a team-private
 * system is hidden (as if unknown) from a caller who holds the global SLO read
 * rule but cannot read that system.
 */

function objective({ id, systemId }: { id: string; systemId: string }) {
  return {
    id,
    systemId,
    healthCheckConfigurationId: null,
    target: 99.9,
    windowDays: 30,
    dependencyExclusion: "strict" as const,
    excludeMaintenanceWindows: false,
    burnRateThresholds: {
      warningPercent: 50,
      criticalPercent: 80,
      fastBurnMultiplier: 5,
    },
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

const OBJECTIVES = {
  "o-private": objective({ id: "o-private", systemId: "sys-private" }),
  "o-public": objective({ id: "o-public", systemId: "sys-a" }),
} as Record<string, ReturnType<typeof objective>>;

const STATUS = {
  objectiveId: "x",
  systemId: "x",
  target: 99.9,
  windowDays: 30,
  healthCheckConfigurationId: null,
  healthCheckConfigurationName: null,
  currentAvailability: 100,
  strictAvailability: 100,
  errorBudgetTotalMinutes: 1,
  errorBudgetConsumedMinutes: 0,
  errorBudgetConsumedStrictMinutes: 0,
  errorBudgetRemainingMinutes: 1,
  errorBudgetRemainingPercent: 100,
  burnRate: null,
  dependencyExclusion: "strict" as const,
  isBreaching: false,
  hasOpenDowntime: false,
  attribution: [],
};

const EVENT = {
  id: "ev-1",
  objectiveId: "o-public",
  systemId: "sys-a",
  startTime: new Date(),
  endTime: null,
  durationSeconds: null,
  attributionType: "self" as const,
  upstreamSystemId: null,
  upstreamSystemName: null,
  source: "healthcheck" as const,
};

function build() {
  const getRecentDowntimeEvents = mock(async () => [EVENT]);
  const getDailySnapshots = mock(async () => [{ date: "2026-01-01" }]);
  const service = {
    getObjective: async ({ id }: { id: string }) => OBJECTIVES[id],
    getRecentDowntimeEvents,
    getDailySnapshots,
  };
  const engine = {
    reconcileOrphanedDowntime: async () => {},
    computeStatus: async () => STATUS,
  };
  const router = createRouter({
    service: service as never,
    engine: engine as never,
    signalService: {} as never,
    rpcClient: {} as never,
    cache: {
      wrapObjective: (_id: string, load: () => Promise<unknown>) => load(),
    } as never,
  });
  return { router, getRecentDowntimeEvents, getDailySnapshots };
}

function outsider() {
  const base = createMockRpcContext({
    pluginMetadata: { pluginId: "slo" },
    user: {
      type: "user",
      id: "u1",
      accessRules: ["slo.slo.read", "catalog.system.read"],
    },
  });
  return {
    ...base,
    auth: {
      ...base.auth,
      listAccessibleObjectIds: async (p: { objectIds: string[] }) =>
        p.objectIds.filter((id) => id !== "sys-private"),
    },
  };
}

describe("slo detail reads honour private systems", () => {
  it("getObjective hides an objective of a private system, shows a public one", async () => {
    const { router } = build();
    const context = outsider();
    expect(
      await call(router.getObjective, { id: "o-private" }, { context }),
    ).toBeNull();
    expect(
      (await call(router.getObjective, { id: "o-public" }, { context }))
        ?.objective.id,
    ).toBe("o-public");
  });

  it("getDowntimeEvents returns nothing for a private system's objective", async () => {
    const { router, getRecentDowntimeEvents } = build();
    const context = outsider();
    expect(
      await call(router.getDowntimeEvents, { objectiveId: "o-private" }, { context }),
    ).toEqual({ events: [] });
    expect(getRecentDowntimeEvents).not.toHaveBeenCalled();
    expect(
      (await call(router.getDowntimeEvents, { objectiveId: "o-public" }, { context }))
        .events,
    ).toHaveLength(1);
  });

  it("getDailySnapshots returns nothing for a private system's objective", async () => {
    const { router, getDailySnapshots } = build();
    const context = outsider();
    const input = {
      startDate: new Date("2026-01-01"),
      endDate: new Date("2026-01-02"),
    };
    expect(
      await call(
        router.getDailySnapshots,
        { objectiveId: "o-private", ...input },
        { context },
      ),
    ).toEqual({ snapshots: [] });
    expect(getDailySnapshots).not.toHaveBeenCalled();
  });

  it("a team member of the private system still reads it", async () => {
    const { router } = build();
    const base = outsider();
    const member = {
      ...base,
      auth: {
        ...base.auth,
        listAccessibleObjectIds: async (p: { objectIds: string[] }) => p.objectIds,
      },
    };
    expect(
      (await call(router.getObjective, { id: "o-private" }, { context: member }))
        ?.objective.id,
    ).toBe("o-private");
  });
});
