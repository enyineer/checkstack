import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { AuthUser, RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  defineAccessRule,
  evaluateAccess,
  type InheritanceKind,
  type ObjectAccessAction,
  type ObjectTuple, testPluginMetadata } from "@checkstack/common";
import type { TriageIssueDraft } from "@checkstack/triage-common";
import { createTriageRouter } from "./router";
import type { TriageService } from "./service";
import { gateSources, type SystemAccessResolver } from "@checkstack/triage-backend-api";

/**
 * Team access for triage, driven by the SAME pure `evaluateAccess` the auth
 * backend runs.
 *
 * - Acknowledging is OPERATE on the system an issue belongs to (`parent`
 *   on `catalog.system`): a team Responder acknowledges what they can see, a
 *   Viewer cannot, and a private system stays closed to a global rule holder
 *   without a team role.
 * - The per-source gate reads children by their own id (an incident, a
 *   maintenance, an SLO). With the inheritance edges those children follow
 *   their systems, so a team role on the system is enough to see them.
 */

const SYSTEM = "catalog.system";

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

interface World {
  tuples: Map<string, ObjectTuple[]>;
  teams: Map<string, string[]>;
  /** child type -> child id -> parent systems, with the edge's kind. */
  edges: Map<
    string,
    { kind: InheritanceKind; links: Map<string, string[]> }
  >;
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
  const edge = world.edges.get(type);
  const parents = edge?.links.get(id) ?? [];
  return evaluateAccess({
    tuples: world.tuples.get(`${type}:${id}`) ?? [],
    userTeamIds: world.teams.get(userId) ?? [],
    action,
    hasGlobalAccess,
    inherited:
      edge && parents.length > 0
        ? {
            kind: edge.kind,
            parents: parents.map((p) => ({
              id: p,
              tuples: world.tuples.get(`${SYSTEM}:${p}`) ?? [],
            })),
          }
        : undefined,
  });
}

function scenario() {
  const world: World = {
    tuples: new Map([
      [
        `${SYSTEM}:S1`,
        [
          team("team-a", "responder"),
          team("team-v", "viewer"),
        ],
      ],
      [`${SYSTEM}:S2`, []],
    ]),
    teams: new Map([
      ["alice", ["team-a"]], // Responder on S1
      ["vera", ["team-v"]], // Viewer on S1
      ["gina", []], // global rule holder, no team
    ]),
    edges: new Map([
      [
        "maintenance.maintenance",
        {
          kind: "operational" as const,
          links: new Map([
            ["m-s1", ["S1"]],
            ["m-s2", ["S2"]],
          ]),
        },
      ],
      [
        "slo.slo",
        {
          kind: "configuration" as const,
          links: new Map([
            ["o-s1", ["S1"]],
            ["o-s2", ["S2"]],
          ]),
        },
      ],
    ]),
  };
  return world;
}

function fakeAuth(world: World) {
  const base = createMockRpcContext().auth;
  interface Args {
    userId: string;
    objectType: string;
    action: ObjectAccessAction;
    hasGlobalAccess: boolean;
  }
  const run = ({ id, ...a }: Args & { id: string }) =>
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
    check: ({ objectId, ...a }: Args & { objectId: string }) =>
      Promise.resolve({ hasAccess: run({ id: objectId, ...a }) }),
    listAccessibleObjectIds: ({
      objectIds,
      ...a
    }: Args & { objectIds: string[] }) =>
      Promise.resolve(objectIds.filter((id) => run({ id, ...a }))),
    hasAnyTypeGrant: () => Promise.resolve({ hasGrant: true }),
  };
}

function buildRouter() {
  const acknowledge = mock(async () => ({
    byUserId: "u",
    byName: "U",
    at: "2026-01-01T00:00:00.000Z",
    note: null,
  }));
  const unacknowledge = mock(async () => {});
  const router = createTriageRouter({
    service: { acknowledge, unacknowledge } as unknown as TriageService,
    wallLinks: {} as never,
    probes: {} as never,
    resolveCreatorView: async () => ({}) as never,
    homePreferences: {} as never,
  });
  return { router, acknowledge, unacknowledge };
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
    pluginMetadata: testPluginMetadata({ pluginId: "triage" }),
    user: { type: "user", id: userId, accessRules: rules },
  });
  return { ...base, auth: fakeAuth(world) as unknown as RpcContext["auth"] };
}

describe("acknowledging is operate on the issue's system", () => {
  it("a team Responder acknowledges and un-acknowledges without any global rule", async () => {
    const world = scenario();
    const { router, acknowledge, unacknowledge } = buildRouter();
    const context = caller({ world, userId: "alice" });
    await call(router.acknowledgeSystem, { systemId: "S1" }, { context });
    await call(router.unacknowledgeSystem, { systemId: "S1" }, { context });
    expect(acknowledge).toHaveBeenCalledTimes(1);
    expect(unacknowledge).toHaveBeenCalledTimes(1);
  });

  it("a Responder cannot acknowledge a system it has no role on", async () => {
    const world = scenario();
    const { router } = buildRouter();
    await expect(
      call(router.acknowledgeSystem, { systemId: "S2" }, {
        context: caller({ world, userId: "alice" }),
      }),
    ).rejects.toThrow();
  });

  it("a Viewer cannot acknowledge", async () => {
    const world = scenario();
    const { router, acknowledge } = buildRouter();
    await expect(
      call(router.acknowledgeSystem, { systemId: "S1" }, {
        context: caller({ world, userId: "vera" }),
      }),
    ).rejects.toThrow();
    expect(acknowledge).not.toHaveBeenCalled();
  });

  it("a global operate holder cannot acknowledge a private system without a team role", async () => {
    const world = scenario();
    world.tuples.set(`${SYSTEM}:S2`, [PRIVATE, team("team-p", "responder")]);
    const { router } = buildRouter();
    const rules = ["triage.issues.operate", "catalog.system.read"];
    await expect(
      call(router.acknowledgeSystem, { systemId: "S2" }, {
        context: caller({ world, userId: "gina", rules }),
      }),
    ).rejects.toThrow();
    // ...while the same holder acknowledges a public system.
    await call(router.acknowledgeSystem, { systemId: "S1" }, {
      context: caller({ world, userId: "gina", rules }),
    });
  });
});

describe("the per-source gate resolves children through their systems", () => {
  const draft = (systemId: string, gateResourceId: string): TriageIssueDraft => ({
    systemId,
    dedupeKey: gateResourceId,
    severity: "error",
    title: gateResourceId,
    gateResourceId,
  });
  const maintenanceRule = defineAccessRule({ plugin: { pluginId: "maintenance" }, label: "Maintenance", labelPlural: "Maintenances", resource: "maintenance", level: "read", description: "m" });
  const sloRule = defineAccessRule({ plugin: { pluginId: "slo" }, label: "Slo", labelPlural: "Slos", resource: "slo", level: "read", description: "s" });

  function resolverFor(world: World): SystemAccessResolver {
    const auth = fakeAuth(world);
    return {
      accessibleSystemIds: ({ userId, resourceType, systemIds, action, hasGlobalAccess }) =>
        auth.listAccessibleObjectIds({
          userId,
          objectType: resourceType,
          objectIds: systemIds,
          action,
          hasGlobalAccess,
        }),
    };
  }

  it("a Viewer on S1 sees the maintenance and SLO issues of S1 only", async () => {
    const world = scenario();
    const principal: AuthUser = {
      type: "user",
      id: "vera",
      accessRules: [],
    };
    const results = await gateSources({
      principal,
      resolver: resolverFor(world),
      inputs: [
        {
          sourceId: "test.maintenance",
          accessRule: maintenanceRule,
          drafts: [draft("S1", "m-s1"), draft("S2", "m-s2")],
        },
        {
          sourceId: "test.slo",
          accessRule: sloRule,
          drafts: [draft("S1", "o-s1"), draft("S2", "o-s2")],
        },
      ],
    });
    expect(
      results.map((r) => [r.sourceId, r.drafts.map((d) => d.gateResourceId)]),
    ).toEqual([
      ["test.maintenance", ["m-s1"]],
      ["test.slo", ["o-s1"]],
    ]);
  });

  it("a source that gates on the system itself resolves a team role on it", async () => {
    const world = scenario();
    const results = await gateSources({
      principal: { type: "user", id: "vera", accessRules: [] },
      resolver: resolverFor(world),
      inputs: [
        {
          sourceId: "test.anomaly",
          accessRule: defineAccessRule({ plugin: { pluginId: "anomaly" }, label: "Anomaly feed", labelPlural: "Anomaly feeds", resource: "anomaly_feed", level: "read", description: "a" }),
          resourceType: SYSTEM,
          drafts: [
            { systemId: "S1", dedupeKey: "a1", severity: "warn", title: "a1" },
            { systemId: "S2", dedupeKey: "a2", severity: "warn", title: "a2" },
          ],
        },
      ],
    });
    expect(results[0]?.drafts.map((d) => d.systemId)).toEqual(["S1"]);
  });
});
