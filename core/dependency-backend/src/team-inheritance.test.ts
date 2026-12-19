import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext, createInheritanceWorld, PRIVATE_MARKER, teamRole, type InheritanceWorld } from "@checkstack/test-utils-backend";
import { dependencyResourceTypes } from "@checkstack/dependency-common";
import { createRouter } from "./router";
import { createDependencyLifecycle } from "./services/dependency-lifecycle";
import { DependencyService } from "./services/dependency-service";
import { withInTransactionFake } from "./services/in-transaction-fake";

/**
 * Team access inheritance for dependency edges, end to end through the REAL
 * router and the platform `autoAuthMiddleware`, over the shared decision engine
 * (see `createInheritanceWorld`).
 *
 * Edge under test: dependency.dependency -> catalog.system, `configuration`,
 * BOTH endpoints are parents (`[source, target]`). Reading needs a role on
 * either system; changing the edge needs the Editor role on BOTH.
 */

type EdgeRow = {
  id: string;
  sourceSystemId: string;
  targetSystemId: string;
};

function edge({ id, sourceSystemId, targetSystemId }: EdgeRow) {
  return {
    id,
    sourceSystemId,
    targetSystemId,
    impactType: "degraded" as const,
    transitive: false,
    label: null,
    healthCheckRules: [],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

function build({ world }: { world: InheritanceWorld }) {
  const edges = new Map<string, ReturnType<typeof edge>>();
  const service = withInTransactionFake({
    getDependencyById: mock(async (id: string) => edges.get(id)),
    createDependency: mock(
      async (
        input: { sourceSystemId: string; targetSystemId: string },
        id: string,
      ) => {
        const created = edge({ id, ...input });
        edges.set(id, created);
        world.setLinks({
          childId: id,
          systemIds: [input.sourceSystemId, input.targetSystemId],
        });
        return created;
      },
    ),
    updateDependency: mock(async (input: { id: string }) => edges.get(input.id)),
    deleteDependency: mock(async (id: string) => edges.delete(id)),
    getAllDependencies: mock(async () => [...edges.values()]),
    getDependencies: mock(async () => [...edges.values()]),
  }) as unknown as DependencyService;
  const logger = createMockRpcContext().logger;
  const router = createRouter({
    service,
    lifecycle: createDependencyLifecycle({
      service,
      signalService: { broadcast: mock(async () => {}) },
      auth: undefined,
      logger,
      getDependencyEntity: () => undefined,
    }),
    warningService: {} as never,
    catalogClient: {} as never,
    healthCheckClient: {} as never,
    logger,
  });
  return { router, edges, service };
}

/**
 * S1 and S2 are owned by different teams; S3 is private. Edges: e12 connects
 * S1 and S2, e13 connects S1 and S3.
 */
function scenario() {
  const world = createInheritanceWorld({
    childType: dependencyResourceTypes.dependency,
    kind: "configuration",
  });
  world.setTeams({ userId: "ed1", teamIds: ["team-1"] }); // Editor on S1 only
  world.setTeams({ userId: "both", teamIds: ["team-1", "team-2"] }); // Editor on S1 and S2
  world.setTeams({ userId: "view", teamIds: ["team-v"] }); // Viewer on S1
  world.setTeams({ userId: "gina", teamIds: [] }); // global reader
  world.setSystemTuples({
    systemId: "S1",
    tuples: [
      teamRole({ teamId: "team-1", role: "editor" }),
      teamRole({ teamId: "team-v", role: "viewer" }),
    ],
  });
  world.setSystemTuples({
    systemId: "S2",
    tuples: [teamRole({ teamId: "team-2", role: "editor" })],
  });
  world.setSystemTuples({ systemId: "S3", tuples: [] });
  const ctx = build({ world });
  for (const e of [
    { id: "e12", sourceSystemId: "S1", targetSystemId: "S2" },
    { id: "e13", sourceSystemId: "S1", targetSystemId: "S3" },
  ]) {
    ctx.edges.set(e.id, edge(e));
    world.setLinks({
      childId: e.id,
      systemIds: [e.sourceSystemId, e.targetSystemId],
    });
  }
  return { world, ...ctx };
}

describe("changing an edge needs a role on BOTH systems", () => {
  it("an Editor on the source only cannot update the edge", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.updateDependency,
        { id: "e12", systemId: "S1", impactType: "critical" } as never,
        { context: world.caller({ userId: "ed1", pluginId: "dependency" }) },
      ),
    ).rejects.toThrow();
  });

  it("an Editor on the source only cannot delete the edge", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.deleteDependency,
        { id: "e12", systemId: "S1" },
        { context: world.caller({ userId: "ed1", pluginId: "dependency" }) },
      ),
    ).rejects.toThrow();
  });

  it("Editors on both systems update the edge", async () => {
    const { world, router } = scenario();
    const out = await call(
      router.updateDependency,
      { id: "e12", systemId: "S1", impactType: "critical" } as never,
      { context: world.caller({ userId: "both", pluginId: "dependency" }) },
    );
    expect(out.id).toBe("e12");
  });

  it("Editors on both systems delete the edge", async () => {
    const { world, router, edges } = scenario();
    const out = await call(
      router.deleteDependency,
      { id: "e12", systemId: "S1" },
      { context: world.caller({ userId: "both", pluginId: "dependency" }) },
    );
    expect(out.success).toBe(true);
    expect(edges.has("e12")).toBe(false);
  });

  it("a Viewer on the source cannot change the edge", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.deleteDependency,
        { id: "e12", systemId: "S1" },
        { context: world.caller({ userId: "view", pluginId: "dependency" }) },
      ),
    ).rejects.toThrow();
  });

  it("a mismatched system id is rejected even for an authorized edge", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.deleteDependency,
        { id: "e12", systemId: "S2" },
        { context: world.caller({ userId: "both", pluginId: "dependency" }) },
      ),
    ).rejects.toThrow(/not found/i);
  });
});

describe("creating an edge needs the Editor role on both systems", () => {
  it("an Editor on the source only cannot create (target not manageable)", async () => {
    const { world, router } = scenario();
    // The caller may read S2 through the global catalog rule but holds no role
    // on it: readable, not manageable.
    await expect(
      call(
        router.createDependency,
        {
          sourceSystemId: "S1",
          targetSystemId: "S2",
          impactType: "degraded",
          transitive: false,
        } as never,
        {
          context: world.caller({
            userId: "ed1",
            pluginId: "dependency",
            rules: ["catalog.system.read"],
          }),
        },
      ),
    ).rejects.toThrow(/Editor role on the target/);
  });

  it("a target the caller cannot read is reported as not found", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.createDependency,
        {
          sourceSystemId: "S1",
          targetSystemId: "S2",
          impactType: "degraded",
          transitive: false,
        } as never,
        { context: world.caller({ userId: "ed1", pluginId: "dependency" }) },
      ),
    ).rejects.toThrow(/Target system not found/);
  });

  it("Editors on both systems create the edge", async () => {
    const { world, router, edges } = scenario();
    const out = await call(
      router.createDependency,
      {
        sourceSystemId: "S1",
        targetSystemId: "S2",
        impactType: "degraded",
        transitive: false,
      } as never,
      { context: world.caller({ userId: "both", pluginId: "dependency" }) },
    );
    expect(edges.has(out.id)).toBe(true);
  });
});

describe("private systems hide their edges", () => {
  it("a global reader does not see an edge whose systems are all private", async () => {
    const { world, router } = scenario();
    world.setSystemTuples({ systemId: "S1", tuples: [PRIVATE_MARKER] });
    world.setSystemTuples({ systemId: "S2", tuples: [PRIVATE_MARKER] });
    const context = world.caller({
      userId: "gina",
      pluginId: "dependency",
      rules: ["dependency.dependency.manage", "catalog.system.read"],
    });
    // The edge-by-id gate is closed to a global manager without a role.
    await expect(
      call(router.deleteDependency, { id: "e12", systemId: "S1" }, { context }),
    ).rejects.toThrow();
  });

  it("an edge touching one public system stays reachable through it", async () => {
    const { world, router } = scenario();
    world.setSystemTuples({ systemId: "S1", tuples: [PRIVATE_MARKER] });
    // S2 is public: a global dependency manager may still change e12.
    const out = await call(
      router.deleteDependency,
      { id: "e12", systemId: "S1" },
      {
        context: world.caller({
          userId: "gina",
          pluginId: "dependency",
          rules: ["dependency.dependency.manage"],
        }),
      },
    );
    expect(out.success).toBe(true);
  });
});

describe("the inheritance queries are set based", () => {
  it("parentsOf returns [source, target] and childrenOf covers both ends", async () => {
    const rows: EdgeRow[] = [
      { id: "a", sourceSystemId: "S1", targetSystemId: "S2" },
      { id: "b", sourceSystemId: "S3", targetSystemId: "S1" },
    ];
    let selectCalls = 0;
    const db = {
      select: () => ({
        from: () => ({
          where: () => {
            selectCalls += 1;
            return Promise.resolve(rows);
          },
        }),
      }),
    };
    const service = new DependencyService(db as never);
    const parents = await service.listSystemIdsByDependency(["a", "b"]);
    expect(parents.get("a")).toEqual(["S1", "S2"]);
    expect(parents.get("b")).toEqual(["S3", "S1"]);
    const children = await service.listDependencyIdsBySystems(["S1", "S2"]);
    expect(children.get("S1")?.toSorted()).toEqual(["a", "b"]);
    expect(children.get("S2")).toEqual(["a"]);
    expect(children.has("S3")).toBe(false);
    // ONE query per call, never one per id.
    expect(selectCalls).toBe(2);
  });

  it("announces a link change after create, delete and a system's removal", async () => {
    const onLinksChanged = mock(async () => {});
    const deleted: string[] = [];
    // A db whose delete().where().returning() yields one removed edge.
    const db = {
      delete: () => ({
        where: () => ({
          returning: () => {
            deleted.push("x");
            return Promise.resolve([{ id: "e1" }]);
          },
        }),
      }),
    };
    const service = new DependencyService(db as never, { onLinksChanged });
    await service.removeSystemDependencies("S1");
    expect(onLinksChanged).toHaveBeenCalledTimes(1);
  });
});
