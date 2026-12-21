import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import {
  createInheritanceWorld,
  createMockRpcContext,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import { sloResourceTypes } from "@checkstack/slo-common";
import { createRouter } from "./router";
import { createSloObjectiveWrites } from "./objective-writes";
import { createSloHubContributor } from "./system-hub";

/**
 * Team-private SLOs never leak through the per-SYSTEM reads, end to end
 * through the REAL router and `autoAuthMiddleware`. The reads are gated
 * `parent` / `parentRecord` on `catalog.system`, which proves only that the
 * caller may read the SYSTEM.
 *
 * World: S1 has a team-1 Viewer. `o-pub` and `o-priv` are both on S1;
 * `o-priv` is private to team-2.
 */

const READ_RULES = ["slo.slo.read", "catalog.system.read"];
const STATUS = {
  objectiveId: "x",
  systemId: "S1",
  target: 99.9,
  windowDays: 30,
  healthCheckConfigurationId: null,
  healthCheckConfigurationName: null,
  currentAvailability: 90,
  strictAvailability: 90,
  errorBudgetTotalMinutes: 1,
  errorBudgetConsumedMinutes: 2,
  errorBudgetConsumedStrictMinutes: 2,
  errorBudgetRemainingMinutes: -1,
  errorBudgetRemainingPercent: -100,
  burnRate: null,
  dependencyExclusion: "strict" as const,
  isBreaching: true,
  hasOpenDowntime: false,
  attribution: [],
};

function objective(id: string) {
  return {
    id,
    systemId: "S1",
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
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

function scenario() {
  const world = createInheritanceWorld({
    childType: sloResourceTypes.slo,
    kind: "configuration",
  });
  world.setTeams({ userId: "member", teamIds: ["team-1"] });
  world.setTeams({ userId: "owner", teamIds: ["team-2"] });
  world.setTeams({ userId: "gina", teamIds: [] });
  world.setSystemTuples({
    systemId: "S1",
    tuples: [teamRole({ teamId: "team-1", role: "viewer" })],
  });
  world.setLinks({ childId: "o-pub", systemIds: ["S1"] });
  world.setLinks({ childId: "o-priv", systemIds: ["S1"] });
  world.setChildTuples({
    childId: "o-priv",
    tuples: [PRIVATE_MARKER, teamRole({ teamId: "team-2", role: "viewer" })],
  });
  const objectives = [objective("o-pub"), objective("o-priv")];
  const service = {
    getObjectivesForSystem: mock(async ({ systemId }: { systemId: string }) =>
      systemId === "S1" ? objectives : [],
    ),
    getAchievements: mock(async () => [
      {
        id: "a-1",
        systemId: "S1",
        achievement: "first_steps" as const,
        unlockedAt: new Date("2026-01-08T00:00:00Z"),
      },
    ]),
  };
  const engine = {
    reconcileOrphanedDowntime: async () => {},
    computeStatus: async () => STATUS,
  };
  const cache = {
    wrapSystem: (_id: string, load: () => Promise<unknown>) => load(),
    invalidateForMutation: async () => {},
  };
  const router = createRouter({
    service: service as never,
    engine: engine as never,
    rpcClient: {} as never,
    cache: cache as never,
    writes: createSloObjectiveWrites({
      emitHook: async () => {},
      service: service as never,
      engine: engine as never,
      cache,
      signalService: { broadcast: mock(async () => {}) },
      listAssignedCheckIds: async () => [],
    }),
  });
  const anonymous: RpcContext = {
    ...createMockRpcContext({ pluginMetadata: testPluginMetadata({ pluginId: "slo" }) }),
    user: undefined,
    auth: { ...world.auth, getAnonymousAccessRules: async () => READ_RULES },
  };
  const serviceCaller: RpcContext = {
    ...createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "slo" }),
      user: { type: "service", pluginId: "catalog" },
    }),
    auth: world.auth,
  };
  return {
    world,
    router,
    objectives,
    callers: {
      globalReader: world.caller({ userId: "gina", pluginId: "slo", rules: READ_RULES }),
      member: world.caller({ userId: "member", pluginId: "slo" }),
      owner: world.caller({ userId: "owner", pluginId: "slo", rules: READ_RULES }),
      anonymous,
      service: serviceCaller,
    },
  };
}

type CallerName = keyof ReturnType<typeof scenario>["callers"];

async function single(name: CallerName): Promise<string[]> {
  const { router, callers } = scenario();
  const out = await call(
    router.getObjectivesForSystem,
    { systemId: "S1" },
    { context: callers[name] },
  );
  return out.map((entry) => entry.objective.id).toSorted();
}

async function bulk(name: CallerName): Promise<string[]> {
  const { router, callers } = scenario();
  const out = await call(
    router.getBulkObjectivesForSystems,
    { systemIds: ["S1"] },
    { context: callers[name] },
  );
  return (out.systems.S1 ?? []).map((entry) => entry.objective.id).toSorted();
}

describe("per-system SLO reads hide team-private SLOs", () => {
  for (const [label, read] of [
    ["getObjectivesForSystem", single],
    ["getBulkObjectivesForSystems", bulk],
  ] as const) {
    it(`${label}: a global reader never sees a private SLO`, async () => {
      expect(await read("globalReader")).toEqual(["o-pub"]);
    });
    it(`${label}: an anonymous caller never sees a private SLO`, async () => {
      expect(await read("anonymous")).toEqual(["o-pub"]);
    });
    it(`${label}: the owning team sees its private SLO`, async () => {
      expect(await read("owner")).toEqual(["o-priv", "o-pub"]);
    });
    it(`${label}: a service caller is trusted`, async () => {
      expect(await read("service")).toEqual(["o-priv", "o-pub"]);
    });
  }

  it("getAchievements: system-level rows follow the system's readability", async () => {
    const { router, callers } = scenario();
    const out = await call(
      router.getAchievements,
      { systemId: "S1" },
      { context: callers.globalReader },
    );
    expect(out.achievements.map((a) => a.id)).toEqual(["a-1"]);
  });
});

describe("SLO system hub contributor hides team-private SLOs", () => {
  it("readSituation lists only readable objectives", async () => {
    const { world, objectives, callers } = scenario();
    const contributor = createSloHubContributor({
      getObjectivesForSystem: async () =>
        objectives.map((o) => ({
          objective: o,
          status: { ...STATUS, objectiveId: o.id },
        })),
    });
    const situation = await contributor.readSituation!({
      systemId: "S1",
      environmentId: null,
      user: callers.globalReader.user,
      auth: world.auth,
    });
    expect(JSON.stringify(situation)).not.toContain("o-priv");
    expect(JSON.stringify(situation)).toContain("o-pub");
  });
});
