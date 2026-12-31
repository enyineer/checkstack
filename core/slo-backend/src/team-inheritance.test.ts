import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  evaluateAccess,
  type ObjectAccessAction,
  type ObjectTuple, testPluginMetadata } from "@checkstack/common";
import { createRouter } from "./router";
import { createSloObjectiveWrites } from "./objective-writes";

/**
 * Team access inheritance for SLOs, end to end through the REAL router and the
 * platform `autoAuthMiddleware`. The auth service is a fake whose verdicts come
 * from the SAME pure `evaluateAccess` the auth backend runs, over an in-memory
 * world of relation tuples and objective -> system links.
 *
 * Edge under test: slo.slo -> catalog.system, `configuration` (an objective has
 * exactly one system, so "any" and "every" linked system coincide). SLOs have no
 * operate level: Viewer reads, Editor creates, edits and deletes.
 */

const SYSTEM = "catalog.system";
const OBJECTIVE = "slo.slo";

interface World {
  tuples: Map<string, ObjectTuple[]>;
  links: Map<string, string[]>;
  teams: Map<string, string[]>;
}

function team(id: string, relation: string): ObjectTuple {
  return { relation, subjectType: "team", subjectId: id };
}
const PRIVATE: ObjectTuple = {
  relation: "private",
  subjectType: "public",
  subjectId: "*",
};

function newWorld(): World {
  return { tuples: new Map(), links: new Map(), teams: new Map() };
}

function decide({
  world,
  userId,
  type,
  id,
  action,
  hasGlobalAccess,
}: {
  world: World;
  userId: string;
  type: string;
  id: string;
  action: ObjectAccessAction;
  hasGlobalAccess: boolean;
}): boolean {
  const parents = type === OBJECTIVE ? (world.links.get(id) ?? []) : [];
  return evaluateAccess({
    tuples: world.tuples.get(`${type}:${id}`) ?? [],
    userTeamIds: world.teams.get(userId) ?? [],
    action,
    hasGlobalAccess,
    inherited:
      parents.length > 0
        ? {
            kind: "configuration",
            parents: parents.map((p) => ({
              id: p,
              tuples: world.tuples.get(`${SYSTEM}:${p}`) ?? [],
            })),
          }
        : undefined,
  });
}

const ROLE_LEVEL: Record<string, string[]> = {
  read: ["viewer", "responder", "editor", "owner"],
  operate: ["responder", "editor", "owner"],
  manage: ["editor", "owner"],
};

interface CheckArgs {
  userId: string;
  objectType: string;
  action: ObjectAccessAction;
  hasGlobalAccess: boolean;
}

function fakeAuth(world: World) {
  const base = createMockRpcContext().auth;
  return {
    ...base,
    getAnonymousAccessRules: () => Promise.resolve([] as string[]),
    check: ({ objectId, ...a }: CheckArgs & { objectId: string }) =>
      Promise.resolve({
        hasAccess: decide({
          world,
          userId: a.userId,
          type: a.objectType,
          id: objectId,
          action: a.action,
          hasGlobalAccess: a.hasGlobalAccess,
        }),
      }),
    listAccessibleObjectIds: ({
      objectIds,
      ...a
    }: CheckArgs & { objectIds: string[] }) =>
      Promise.resolve(
        objectIds.filter((id) =>
          decide({
            world,
            userId: a.userId,
            type: a.objectType,
            id,
            action: a.action,
            hasGlobalAccess: a.hasGlobalAccess,
          }),
        ),
      ),
    hasAnyTypeGrant: ({
      userId,
      objectType,
      action,
    }: {
      userId: string;
      objectType: string;
      action: "read" | "operate" | "manage";
    }) => {
      const mine = new Set(world.teams.get(userId) ?? []);
      const types =
        objectType === OBJECTIVE ? [OBJECTIVE, SYSTEM] : [objectType];
      let hasGrant = false;
      for (const [key, tuples] of world.tuples) {
        if (!types.includes(key.split(":")[0]!)) continue;
        if (
          tuples.some(
            (t) =>
              t.subjectType === "team" &&
              mine.has(t.subjectId) &&
              ROLE_LEVEL[action]!.includes(t.relation),
          )
        ) {
          hasGrant = true;
        }
      }
      return Promise.resolve({ hasGrant });
    },
    authorizeCreate: ({
      requestedTeamId,
      hasGlobalManage,
      alreadyAuthorized,
    }: {
      requestedTeamId?: string;
      hasGlobalManage: boolean;
      alreadyAuthorized: boolean;
    }) =>
      hasGlobalManage || alreadyAuthorized
        ? Promise.resolve({
            ownerTeamId: requestedTeamId ?? null,
            isPrivate: false,
          })
        : Promise.reject(new Error("FORBIDDEN")),
    setOwner: mock(() => Promise.resolve()),
  };
}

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

function build({ world }: { world: World }) {
  const rows = new Map<string, ReturnType<typeof objective>>();
  const invalidate = mock(async () => {});
  const service = {
    getObjective: async ({ id }: { id: string }) => rows.get(id),
    listObjectives: async () => [...rows.values()],
    createObjective: mock(async ({ input }: { input: { systemId: string } }) => {
      const created = objective({ id: "new", systemId: input.systemId });
      rows.set("new", created);
      world.links.set("new", [input.systemId]);
      return created;
    }),
    updateObjective: mock(async ({ input }: { input: { id: string } }) =>
      rows.get(input.id),
    ),
    deleteObjective: mock(async ({ id }: { id: string }) => rows.delete(id)),
    getRecentDowntimeEvents: mock(async () => []),
    getDailySnapshots: mock(async () => []),
  };
  const engine = {
    reconcileObjective: async () => {},
    publishBudget: async () => {},
    computeStatus: async () => STATUS,
  };
  const cache = {
    wrapList: async (load: () => Promise<unknown>) => load(),
    wrapObjective: (_id: string, load: () => Promise<unknown>) => load(),
    invalidateForMutation: invalidate,
  };
  const router = createRouter({
    service: service as never,
    engine: engine as never,
    rpcClient: {} as never,
    cache: cache as never,
    writes: createSloObjectiveWrites({
      emitHook: async () => {},
      logger: { warn: () => {} },
      service: service as never,
      engine: engine as never,
      cache,
      signalService: { broadcast: mock(async () => {}) },
      listAssignedCheckIds: async () => [],
    }),
  });
  return { router, rows, invalidate };
}

function caller({
  world,
  userId,
  rules = [],
}: {
  world: World;
  userId: string;
  rules?: string[];
}) {
  const base = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "slo" }),
    user: { type: "user", id: userId, accessRules: rules },
  });
  return { ...base, auth: fakeAuth(world) as unknown as RpcContext["auth"] };
}

function scenario() {
  const world = newWorld();
  world.teams.set("vera", ["team-v"]); // Viewer on S1
  world.teams.set("erin", ["team-e"]); // Editor on S1
  world.teams.set("gina", []); // global reader, no team
  world.tuples.set(`${SYSTEM}:S1`, [
    team("team-v", "viewer"),
    team("team-e", "editor"),
  ]);
  world.tuples.set(`${SYSTEM}:S2`, []);
  const ctx = build({ world });
  for (const [id, systemId] of [
    ["o-s1", "S1"],
    ["o-s2", "S2"],
  ] as const) {
    ctx.rows.set(id, objective({ id, systemId }));
    world.links.set(id, [systemId]);
  }
  return { world, ...ctx };
}

const NEW_OBJECTIVE = { systemId: "S1", target: 99.9, windowDays: 30 };

describe("a team Editor manages the SLOs of its system", () => {
  it("creates an SLO for the system with no owning team and announces the change", async () => {
    const { world, router, invalidate } = scenario();
    const created = await call(router.createObjective, NEW_OBJECTIVE as never, {
      context: caller({ world, userId: "erin" }),
    });
    expect(created.systemId).toBe("S1");
    expect(invalidate).toHaveBeenCalled();
  });

  it("cannot create one for a system it has no role on", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.createObjective,
        { ...NEW_OBJECTIVE, systemId: "S2" } as never,
        { context: caller({ world, userId: "erin" }) },
      ),
    ).rejects.toThrow();
  });

  it("edits and deletes an SLO someone else created", async () => {
    const { world, router } = scenario();
    const context = caller({ world, userId: "erin" });
    await call(router.updateObjective, { id: "o-s1", target: 99.5 } as never, {
      context,
    });
    const out = await call(router.deleteObjective, { id: "o-s1" }, { context });
    expect(out.success).toBe(true);
  });

  it("cannot edit or delete an SLO of another system", async () => {
    const { world, router } = scenario();
    const context = caller({ world, userId: "erin" });
    await expect(
      call(router.updateObjective, { id: "o-s2", target: 99.5 } as never, {
        context,
      }),
    ).rejects.toThrow();
    await expect(
      call(router.deleteObjective, { id: "o-s2" }, { context }),
    ).rejects.toThrow();
  });
});

describe("a team Viewer reads but does not change", () => {
  it("reads the SLO and its history", async () => {
    const { world, router } = scenario();
    const context = caller({ world, userId: "vera" });
    const out = await call(router.getObjective, { id: "o-s1" }, { context });
    expect(out?.objective.id).toBe("o-s1");
    await call(router.getDowntimeEvents, { objectiveId: "o-s1" }, { context });
  });

  it("cannot create, edit or delete", async () => {
    const { world, router } = scenario();
    const context = caller({ world, userId: "vera" });
    await expect(
      call(router.createObjective, NEW_OBJECTIVE as never, { context }),
    ).rejects.toThrow();
    await expect(
      call(router.updateObjective, { id: "o-s1", target: 99 } as never, {
        context,
      }),
    ).rejects.toThrow();
    await expect(
      call(router.deleteObjective, { id: "o-s1" }, { context }),
    ).rejects.toThrow();
  });
});

describe("private systems hide their SLOs", () => {
  const readerRules = ["slo.slo.read", "catalog.system.read"];

  it("a global reader without a team role does not see the SLOs of a private system", async () => {
    const { world, router } = scenario();
    world.tuples.set(`${SYSTEM}:S2`, [PRIVATE, team("team-p", "viewer")]);
    const context = caller({ world, userId: "gina", rules: readerRules });
    const list = await call(router.listObjectives, {}, { context });
    expect(list.objectives.map((o) => o.objective.id)).toEqual(["o-s1"]);
    await expect(
      call(router.getObjective, { id: "o-s2" }, { context }),
    ).rejects.toThrow(/Access denied/);
    await expect(
      call(router.getDowntimeEvents, { objectiveId: "o-s2" }, { context }),
    ).rejects.toThrow(/Access denied/);
    await expect(
      call(
        router.getDailySnapshots,
        {
          objectiveId: "o-s2",
          startDate: new Date("2026-01-01"),
          endDate: new Date("2026-01-02"),
        },
        { context },
      ),
    ).rejects.toThrow(/Access denied/);
  });

  it("the systemIds filter narrows the list and never reveals a system the caller cannot read", async () => {
    const { world, router } = scenario();
    world.tuples.set(`${SYSTEM}:S2`, [PRIVATE, team("team-p", "viewer")]);
    const context = caller({ world, userId: "gina", rules: readerRules });
    const ids = async (input: { systemIds?: string[] } | undefined) =>
      (await call(router.listObjectives, input, { context })).objectives.map((o) => o.objective.id);
    expect(await ids(undefined)).toEqual(["o-s1"]);
    expect(await ids({})).toEqual(["o-s1"]);
    expect(await ids({ systemIds: ["S1"] })).toEqual(["o-s1"]);
    // Naming the private system asks for nothing the caller may read.
    expect(await ids({ systemIds: ["S2"] })).toEqual([]);
    expect(await ids({ systemIds: ["S1", "S2"] })).toEqual(["o-s1"]);
    expect(await ids({ systemIds: [] })).toEqual([]);
    expect(await ids({ systemIds: ["unknown"] })).toEqual([]);
  });

  it("the systemIds filter keeps only the named systems among the readable ones", async () => {
    const { world, router } = scenario();
    const context = caller({ world, userId: "gina", rules: readerRules });
    const ids = async (systemIds?: string[]) =>
      (await call(router.listObjectives, { systemIds }, { context })).objectives
        .map((o) => o.objective.id)
        .toSorted();
    expect(await ids()).toEqual(["o-s1", "o-s2"]);
    expect(await ids(["S2"])).toEqual(["o-s2"]);
    expect(await ids(["S1", "S2"])).toEqual(["o-s1", "o-s2"]);
  });

  it("the private system's team reads them through the inherited role", async () => {
    const { world, router } = scenario();
    world.tuples.set(`${SYSTEM}:S2`, [PRIVATE, team("team-p", "viewer")]);
    world.teams.set("pat", ["team-p"]);
    const out = await call(router.getObjective, { id: "o-s2" }, {
      context: caller({ world, userId: "pat" }),
    });
    expect(out?.objective.id).toBe("o-s2");
  });
});
