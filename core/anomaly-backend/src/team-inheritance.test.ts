import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  evaluateAccess,
  type ObjectAccessAction,
  type ObjectTuple, testPluginMetadata } from "@checkstack/common";
import { createRouter } from "./router";
import type { AnomalyService } from "./service";
import type { AnomalyRouterCache } from "./router-cache";

/**
 * Team access for the anomaly feed, end to end through the REAL router and the
 * platform `autoAuthMiddleware`, with a fake auth whose verdicts come from the
 * SAME pure `evaluateAccess` the auth backend runs.
 *
 * Anomalies have no grants of their own: every decision is taken on the
 * SYSTEM an anomaly belongs to (suppress / unsuppress / reads), or on the
 * health-check CONFIGURATION whose detection settings are edited, which itself
 * inherits from its assigned systems (`configuration` edge: read any, manage
 * every).
 */

const SYSTEM = "catalog.system";
const CONFIG = "healthcheck.healthcheck";

interface World {
  tuples: Map<string, ObjectTuple[]>;
  /** configuration id -> assigned systems. */
  assigned: Map<string, string[]>;
  teams: Map<string, string[]>;
}

const team = (id: string, relation: string): ObjectTuple => ({
  relation,
  subjectType: "team",
  subjectId: id,
});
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
  const parents = type === CONFIG ? (world.assigned.get(id) ?? []) : [];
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
    hasAnyTypeGrant: () => Promise.resolve({ hasGrant: true }),
  };
}

function scenario() {
  const world: World = {
    tuples: new Map([
      [
        `${SYSTEM}:S1`,
        [
          team("team-a", "responder"),
          team("team-v", "viewer"),
          team("team-e", "editor"),
        ],
      ],
      [`${SYSTEM}:S2`, [team("team-e2", "editor")]],
    ]),
    assigned: new Map([["C1", ["S1", "S2"]]]),
    teams: new Map([
      ["alice", ["team-a"]], // Responder on S1
      ["vera", ["team-v"]], // Viewer on S1
      ["erin", ["team-e"]], // Editor on S1 only
      ["ed2", ["team-e", "team-e2"]], // Editor on S1 and S2
      ["gina", []], // global reader, no team
    ]),
  };
  const suppressAnomaly = mock(async () => true);
  const unsuppressAnomaly = mock(async () => true);
  const updateAnomalyConfig = mock(async () => ({ version: 1, data: {} }));
  const service = {
    suppressAnomaly,
    unsuppressAnomaly,
    updateAnomalyConfig,
    getAnomalyConfig: mock(async () => ({ version: 1, data: {} })),
    listAnomalySystemIds: async () => ["S1", "S2"],
    getAnomalies: mock(async (q: { systemId?: string; systemIds?: string[] }) =>
      (q.systemId ? [q.systemId] : (q.systemIds ?? ["S1", "S2"])).map(
        (systemId) => anomalyDto({ systemId }),
      ),
    ),
  } as unknown as AnomalyService;
  const router = createRouter(
    service,
    createMockRpcContext().logger,
    {
      invalidateAnomalies: async () => {},
      invalidateBaselines: async () => {},
      wrapAnomalies: async (_k: unknown, load: () => Promise<unknown>) => load(),
    } as unknown as AnomalyRouterCache,
  );
  return { world, router, suppressAnomaly, unsuppressAnomaly, updateAnomalyConfig, service };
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
    pluginMetadata: testPluginMetadata({ pluginId: "anomaly" }),
    user: { type: "user", id: userId, accessRules: rules },
  });
  return { ...base, auth: fakeAuth(world) as unknown as RpcContext["auth"] };
}

/** A schema-valid anomaly row of `systemId`. */
const anomalyDto = ({ systemId }: { systemId: string }) => ({
  id: `a-${systemId}`,
  systemId,
  configurationId: "C1",
  environmentId: null,
  fieldPath: "latencyMs",
  kind: "spike" as const,
  state: "anomaly" as const,
  direction: "above" as const,
  baselineValue: null,
  baselineStdDev: null,
  observedValue: "1",
  deviation: 1,
  suspiciousRunCount: 0,
  confirmationThreshold: 3,
  startedAt: "2026-01-01T00:00:00.000Z",
  confirmedAt: null,
  recoveredAt: null,
  suppressedAt: null,
  suppressedValue: null,
  suppressedBaseline: null,
  metadata: null,
});

const SUPPRESS = { systemId: "S1", anomalyId: "a-1" };

describe("a team Responder acknowledges (suppresses) anomalies of its system", () => {
  it("suppresses and unsuppresses without any global anomaly rule", async () => {
    const { world, router, suppressAnomaly, unsuppressAnomaly } = scenario();
    const context = caller({ world, userId: "alice" });
    await call(router.suppressAnomaly, SUPPRESS, { context });
    await call(router.unsuppressAnomaly, SUPPRESS, { context });
    expect(suppressAnomaly).toHaveBeenCalledTimes(1);
    expect(unsuppressAnomaly).toHaveBeenCalledTimes(1);
  });

  it("cannot suppress anomalies of a system it has no role on", async () => {
    const { world, router } = scenario();
    await expect(
      call(router.suppressAnomaly, { ...SUPPRESS, systemId: "S2" }, {
        context: caller({ world, userId: "alice" }),
      }),
    ).rejects.toThrow();
  });

  it("cannot change detection settings (that is the Editor role)", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.updateAnomalyConfig,
        { configurationId: "C1", config: {} } as never,
        { context: caller({ world, userId: "alice" }) },
      ),
    ).rejects.toThrow();
  });
});

describe("a team Viewer reads but does not suppress", () => {
  it("cannot suppress or unsuppress", async () => {
    const { world, router } = scenario();
    const context = caller({ world, userId: "vera" });
    await expect(
      call(router.suppressAnomaly, SUPPRESS, { context }),
    ).rejects.toThrow();
    await expect(
      call(router.unsuppressAnomaly, SUPPRESS, { context }),
    ).rejects.toThrow();
  });

  it("reads the feed of its system", async () => {
    const { world, router } = scenario();
    const out = await call(
      router.getAnomalies,
      { systemId: "S1" } as never,
      {
        context: caller({
          world,
          userId: "vera",
          rules: ["anomaly.anomaly_feed.read"],
        }),
      },
    );
    expect(out.map((a) => a.systemId)).toEqual(["S1"]);
  });
});

describe("detection settings follow the health check's assigned systems", () => {
  it("an Editor on every assigned system edits them", async () => {
    const { world, router, updateAnomalyConfig } = scenario();
    await call(
      router.updateAnomalyConfig,
      { configurationId: "C1", config: {} } as never,
      { context: caller({ world, userId: "ed2" }) },
    );
    expect(updateAnomalyConfig).toHaveBeenCalledTimes(1);
  });

  it("an Editor on only one of the assigned systems cannot", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.updateAnomalyConfig,
        { configurationId: "C1", config: {} } as never,
        { context: caller({ world, userId: "erin" }) },
      ),
    ).rejects.toThrow();
  });

  it("a Viewer on one assigned system reads them (any assigned system)", async () => {
    const { world, router } = scenario();
    const out = await call(
      router.getAnomalyConfig,
      { configurationId: "C1" },
      { context: caller({ world, userId: "vera" }) },
    );
    expect(out.version).toBe(1);
  });
});

describe("private systems hide their anomalies", () => {
  const readerRules = ["anomaly.anomaly_feed.read", "catalog.system.read"];

  it("a global reader without a team role gets only the anomalies of visible systems, and cannot suppress", async () => {
    const { world, router } = scenario();
    world.tuples.set(`${SYSTEM}:S2`, [PRIVATE, team("team-p", "viewer")]);
    const context = caller({ world, userId: "gina", rules: readerRules });
    const out = await call(router.getAnomalies, {} as never, { context });
    expect(out.map((a) => a.systemId)).toEqual(["S1"]);
    await expect(
      call(router.getAnomalies, { systemId: "S2" } as never, { context }),
    ).rejects.toThrow(/Access denied/);
    await expect(
      call(
        router.suppressAnomaly,
        { systemId: "S2", anomalyId: "a-1" },
        {
          context: caller({
            world,
            userId: "gina",
            rules: [...readerRules, "anomaly.anomaly_feed.operate"],
          }),
        },
      ),
    ).rejects.toThrow();
  });

  it("the private system's team still suppresses through its role", async () => {
    const { world, router, suppressAnomaly } = scenario();
    world.tuples.set(`${SYSTEM}:S2`, [PRIVATE, team("team-p", "responder")]);
    world.teams.set("pat", ["team-p"]);
    await call(
      router.suppressAnomaly,
      { systemId: "S2", anomalyId: "a-1" },
      { context: caller({ world, userId: "pat" }) },
    );
    expect(suppressAnomaly).toHaveBeenCalledTimes(1);
  });
});
