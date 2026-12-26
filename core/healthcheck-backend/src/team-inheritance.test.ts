import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  evaluateAccess,
  type ObjectAccessAction,
  type ObjectTuple, testPluginMetadata } from "@checkstack/common";
import { createHealthCheckRouter } from "./router";
import { createStubHealthCheckCache } from "./cache-test-stub";

/**
 * Team access inheritance for health-check configurations, end to end through
 * the REAL router and the platform `autoAuthMiddleware`. The auth service is a
 * fake whose verdicts come from the SAME pure `evaluateAccess` the auth backend
 * runs, over an in-memory world of relation tuples and configuration -> system
 * assignments.
 *
 * Edge under test: healthcheck.healthcheck -> catalog.system, `configuration`
 * (read: ANY assigned system; operate and manage: EVERY assigned system).
 */

const SYSTEM = "catalog.system";
const CONFIG_TYPE = "healthcheck.healthcheck";
const CONFIG_ID = "12345678-1234-4234-8234-123456789012";

interface World {
  tuples: Map<string, ObjectTuple[]>;
  /** The systems CONFIG_ID is assigned to. */
  assigned: string[];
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
  const parents = type === CONFIG_TYPE ? world.assigned : [];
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
  const run = ({ id, ...a }: CheckArgs & { id: string }) =>
    decide({
      world,
      userId: a.userId,
      type: a.objectType,
      id,
      action: a.action,
      hasGlobalAccess: a.hasGlobalAccess,
    });
  return {
    ...base,
    getAnonymousAccessRules: () => Promise.resolve([] as string[]),
    check: ({ objectId, ...a }: CheckArgs & { objectId: string }) =>
      Promise.resolve({ hasAccess: run({ id: objectId, ...a }) }),
    listAccessibleObjectIds: ({
      objectIds,
      ...a
    }: CheckArgs & { objectIds: string[] }) =>
      Promise.resolve(objectIds.filter((id) => run({ id, ...a }))),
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
        objectType === CONFIG_TYPE ? [CONFIG_TYPE, SYSTEM] : [objectType];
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
    authorizeCreate: () =>
      Promise.resolve({ ownerTeamId: null, isPrivate: false }),
    setOwner: mock(() => Promise.resolve()),
  };
}

const CONFIG_ROW = {
  id: CONFIG_ID,
  name: "Payments API root",
  strategyId: "healthcheck-http.http",
  config: { url: "https://api.example.com/healthz" },
  collectors: null,
  intervalSeconds: 60,
  paused: false,
  createdAt: new Date(),
  updatedAt: new Date(),
};

/**
 * A db serving the selects and writes these handlers issue, disambiguated by
 * the projected columns (see router-assignment-access.test.ts).
 */
function createDb({ assigned }: { assigned: string[] }) {
  const assignmentRows = assigned.map((systemId) => ({
    systemId,
    enabled: true,
    stateThresholds: null,
    satelliteIds: null,
    environmentIds: null,
    includeLocal: true,
    notificationPolicy: null,
    recoverySeconds: null,
  }));
  const db = {
    select: (projection?: Record<string, unknown>) => ({
      from: () => {
        const rows =
          projection === undefined
            ? [CONFIG_ROW]
            : "enabled" in projection
              ? assignmentRows
              : assigned.map((systemId) => ({ systemId }));
        return Object.assign(Promise.resolve(rows), {
          where: () =>
            // `.for("update")` row locks inside the assignment transactions.
            Object.assign(Promise.resolve(rows), { for: () => Promise.resolve(rows) }),
        });
      },
    }),
    transaction: <T,>(fn: (tx: unknown) => Promise<T>) => fn(db),
    update: () => ({ set: () => ({ where: () => Promise.resolve() }) }),
    delete: () => ({ where: () => Promise.resolve() }),
    insert: () => ({
      values: () => ({
        onConflictDoUpdate: () => Promise.resolve(),
        onConflictDoNothing: () => Promise.resolve(),
        returning: () => Promise.resolve([]),
      }),
    }),
    execute: () => Promise.resolve(),
  };
  return db;
}

function buildRouter({ assigned }: { assigned: string[] }) {
  return createHealthCheckRouter({
    database: createDb({ assigned }) as never,
    registry: { getStrategy: mock(() => undefined) } as never,
    collectorRegistry: { getCollector: mock(() => undefined) } as never,
    signalService: { broadcast: mock(() => Promise.resolve()) } as never,
    getEmitHook: () => undefined,
    cache: createStubHealthCheckCache(),
    settings: {
      get: mock(async () => undefined),
      set: mock(async () => {}),
    } as never,
    catalogClient: {
      getSystem: mock(async () => null),
      listSystems: mock(async () => ({
        systems: [
          { id: "S1", name: "Payments" },
          { id: "S2", name: "Checkout" },
          { id: "S3", name: "Secret" },
        ],
      })),
    } as never,
    maintenanceClient: {
      hasActiveMaintenance: mock(async () => ({ active: false })),
    } as never,
    logger: {
      debug: mock(() => {}),
      info: mock(() => {}),
      warn: mock(() => {}),
      error: mock(() => {}),
    } as never,
  });
}

function scenario({ assigned }: { assigned: string[] }) {
  const world: World = {
    tuples: new Map(),
    assigned,
    teams: new Map([
      ["alice", ["team-a"]], // Responder on S1
      ["vera", ["team-v"]], // Viewer on S1
      ["erin", ["team-e"]], // Editor on S1 only
      ["ed2", ["team-e", "team-e2"]], // Editor on S1 and S2
      ["gina", []], // global reader, no team
    ]),
  };
  world.tuples.set(`${SYSTEM}:S1`, [
    team("team-a", "responder"),
    team("team-v", "viewer"),
    team("team-e", "editor"),
  ]);
  world.tuples.set(`${SYSTEM}:S2`, [team("team-e2", "editor")]);
  return { world, router: buildRouter({ assigned }) };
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
    pluginMetadata: testPluginMetadata({ pluginId: "healthcheck" }),
    user: { type: "user", id: userId, accessRules: rules },
  });
  return { ...base, auth: fakeAuth(world) as unknown as RpcContext["auth"] };
}

const RETENTION = {
  systemId: "S1",
  configurationId: CONFIG_ID,
  retentionConfig: null,
};

describe("a team Responder operates a check on its system", () => {
  it("pauses and resumes a check assigned to its system", async () => {
    const { world, router } = scenario({ assigned: ["S1"] });
    const context = caller({ world, userId: "alice" });
    await call(router.pauseConfiguration, { id: CONFIG_ID }, { context });
    await call(router.resumeConfiguration, { id: CONFIG_ID }, { context });
  });

  it("cannot change its configuration (that is the Editor role)", async () => {
    const { world, router } = scenario({ assigned: ["S1"] });
    await expect(
      call(router.updateRetentionConfig, RETENTION as never, {
        context: caller({ world, userId: "alice" }),
      }),
    ).rejects.toThrow();
  });

  it("cannot pause a check that also runs on a system it has no role on (every linked system)", async () => {
    const { world, router } = scenario({ assigned: ["S1", "S2"] });
    await expect(
      call(router.pauseConfiguration, { id: CONFIG_ID }, {
        context: caller({ world, userId: "alice" }),
      }),
    ).rejects.toThrow();
  });
});

describe("configuration changes need a role on EVERY assigned system", () => {
  it("an Editor on the only assigned system changes the check", async () => {
    const { world, router } = scenario({ assigned: ["S1"] });
    await call(router.updateRetentionConfig, RETENTION as never, {
      context: caller({ world, userId: "erin" }),
    });
  });

  it("an Editor on S1 only cannot change a check assigned to S1 and S2", async () => {
    const { world, router } = scenario({ assigned: ["S1", "S2"] });
    await expect(
      call(router.updateRetentionConfig, RETENTION as never, {
        context: caller({ world, userId: "erin" }),
      }),
    ).rejects.toThrow();
  });

  it("an Editor on both S1 and S2 changes it", async () => {
    const { world, router } = scenario({ assigned: ["S1", "S2"] });
    await call(router.updateRetentionConfig, RETENTION as never, {
      context: caller({ world, userId: "ed2" }),
    });
  });

  it("a team-less caller without the manage rule cannot change it", async () => {
    const { world, router } = scenario({ assigned: ["S1"] });
    await expect(
      call(router.updateRetentionConfig, RETENTION as never, {
        context: caller({ world, userId: "gina" }),
      }),
    ).rejects.toThrow();
  });
});

describe("a team Viewer reads but does not change", () => {
  it("reads a check assigned to S1 and S2 through ANY assigned system", async () => {
    const { world, router } = scenario({ assigned: ["S1", "S2"] });
    const out = await call(router.getConfiguration, { id: CONFIG_ID }, {
      context: caller({ world, userId: "vera" }),
    });
    expect(out?.name).toBe("Payments API root");
  });

  it("sees only the assignment rows of systems it can read", async () => {
    const { world, router } = scenario({ assigned: ["S1", "S2"] });
    const rows = await call(
      router.getConfigurationAssignments,
      { configurationId: CONFIG_ID },
      { context: caller({ world, userId: "vera" }) },
    );
    expect(rows.map((r) => r.systemId)).toEqual(["S1"]);
  });

  it("an Editor on every assigned system sees every row", async () => {
    const { world, router } = scenario({ assigned: ["S1", "S2"] });
    const rows = await call(
      router.getConfigurationAssignments,
      { configurationId: CONFIG_ID },
      { context: caller({ world, userId: "ed2" }) },
    );
    expect(rows.map((r) => r.systemId).toSorted()).toEqual(["S1", "S2"]);
  });

  it("cannot pause or change the check", async () => {
    const { world, router } = scenario({ assigned: ["S1"] });
    const context = caller({ world, userId: "vera" });
    await expect(
      call(router.pauseConfiguration, { id: CONFIG_ID }, { context }),
    ).rejects.toThrow();
    await expect(
      call(router.updateRetentionConfig, RETENTION as never, { context }),
    ).rejects.toThrow();
  });
});

describe("private systems hide their checks", () => {
  const readerRules = [
    "healthcheck.healthcheck.read",
    "catalog.system.read",
  ];

  it("a global reader without a team role cannot read a check assigned only to a private system", async () => {
    const { world, router } = scenario({ assigned: ["S3"] });
    world.tuples.set(`${SYSTEM}:S3`, [PRIVATE, team("team-p", "viewer")]);
    const context = caller({ world, userId: "gina", rules: readerRules });
    // Same answer as a missing id: no existence leak.
    expect(
      await call(router.getConfiguration, { id: CONFIG_ID }, { context }),
    ).toBeNull();
    await expect(
      call(
        router.getConfigurationAssignments,
        { configurationId: CONFIG_ID },
        { context },
      ),
    ).rejects.toThrow(/read access/i);
  });

  it("the private system's team reads it through the inherited role", async () => {
    const { world, router } = scenario({ assigned: ["S3"] });
    world.tuples.set(`${SYSTEM}:S3`, [PRIVATE, team("team-p", "viewer")]);
    world.teams.set("pat", ["team-p"]);
    const out = await call(router.getConfiguration, { id: CONFIG_ID }, {
      context: caller({ world, userId: "pat" }),
    });
    expect(out?.id).toBe(CONFIG_ID);
  });

  it("a check also assigned to a public system stays readable by global readers", async () => {
    const { world, router } = scenario({ assigned: ["S1", "S3"] });
    world.tuples.set(`${SYSTEM}:S3`, [PRIVATE]);
    const out = await call(router.getConfiguration, { id: CONFIG_ID }, {
      context: caller({ world, userId: "gina", rules: readerRules }),
    });
    expect(out?.id).toBe(CONFIG_ID);
  });

  it("a global reader cannot attach a private check to another system", async () => {
    const { world, router } = scenario({ assigned: ["S3"] });
    world.tuples.set(`${SYSTEM}:S3`, [PRIVATE, team("team-p", "viewer")]);
    await expect(
      call(
        router.associateSystem,
        {
          systemId: "S1",
          body: { configurationId: CONFIG_ID, enabled: true },
        },
        {
          context: caller({
            world,
            userId: "gina",
            rules: [...readerRules, "catalog.system.manage", "healthcheck.healthcheck.manage"],
          }),
        },
      ),
    ).rejects.toThrow(/read access to the configuration/i);
  });
});
