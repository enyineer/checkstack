import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import {
  createInheritanceWorld,
  createMockRpcContext,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import { dependencyResourceTypes } from "@checkstack/dependency-common";
import { createRouter } from "./router";
import type { DependencyService } from "./services/dependency-service";
import { WarningEvaluationService } from "./services/warning-evaluation-service";

/**
 * The per-system dependency reads are keyed by a SYSTEM id, so they are
 * authorized on `catalog.system` (read), end to end through the REAL router and
 * `autoAuthMiddleware`. Before, they were `{ by: "id" }` on the dependency type,
 * which (a) 403'd a team member of the system (no dependency grant is ever
 * keyed by a system id) and (b) let a global reader read a team-private
 * system's edges. Warnings are derived only from edges whose systems the caller
 * can read, so an unreadable upstream never leaks its name.
 *
 * World: S1 (team-1 viewer) depends on S2 (public) and on S3 (private, no
 * team). Every upstream is down.
 */

const NAMES: Record<string, string> = {
  S1: "Checkout",
  S2: "Payments",
  S3: "Secret Ledger",
};

function edge(id: string, sourceSystemId: string, targetSystemId: string) {
  return {
    id,
    sourceSystemId,
    targetSystemId,
    impactType: "critical" as const,
    transitive: false,
    label: null,
    healthCheckRules: [],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
  };
}

function scenario() {
  const world = createInheritanceWorld({
    childType: dependencyResourceTypes.dependency,
    kind: "configuration",
  });
  world.setTeams({ userId: "member", teamIds: ["team-1"] });
  world.setTeams({ userId: "gina", teamIds: [] });
  world.setTeams({ userId: "nobody", teamIds: [] });
  world.setSystemTuples({
    systemId: "S1",
    tuples: [teamRole({ teamId: "team-1", role: "viewer" })],
  });
  world.setSystemTuples({ systemId: "S2", tuples: [] });
  world.setSystemTuples({ systemId: "S3", tuples: [PRIVATE_MARKER] });
  const edges = [edge("e12", "S1", "S2"), edge("e13", "S1", "S3")];
  for (const e of edges) {
    world.setLinks({
      childId: e.id,
      systemIds: [e.sourceSystemId, e.targetSystemId],
    });
  }
  const service = {
    getAllDependencies: mock(async () => edges),
    getDependencies: mock(async ({ systemId }: { systemId: string }) =>
      edges.filter(
        (e) => e.sourceSystemId === systemId || e.targetSystemId === systemId,
      ),
    ),
  } as unknown as DependencyService;
  const down = (id: string) => ({
    status: id === "S1" ? "healthy" : "unhealthy",
    checkStatuses: [],
    environments: {},
  });
  const router = createRouter({
    service,
    warningService: new WarningEvaluationService(),
    // Read-only procedures under test never reach the write lifecycle.
    lifecycle: {} as never,
    catalogClient: {
      listSystems: mock(async () => ({
        systems: Object.entries(NAMES).map(([id, name]) => ({ id, name })),
      })),
    } as never,
    healthCheckClient: {
      getBulkSystemHealthMatrix: mock(
        async ({ systemIds }: { systemIds: string[] }) => ({
          statuses: Object.fromEntries(systemIds.map((id) => [id, down(id)])),
        }),
      ),
    } as never,
    logger: createMockRpcContext().logger,
  });
  /** A global reader of dependencies AND systems (no team role). */
  const globalReader = world.caller({
    userId: "gina",
    pluginId: "dependency",
    rules: ["dependency.dependency.read", "catalog.system.read"],
  });
  /** A team member with the Viewer role on S1 and no global rule. */
  const member = world.caller({ userId: "member", pluginId: "dependency" });
  /** Neither a global rule nor a team role. */
  const nobody = world.caller({ userId: "nobody", pluginId: "dependency" });
  return { router, globalReader, member, nobody };
}

describe("listSystemDependencies is authorized on catalog.system", () => {
  it("a team member of the system reads its edges (no global rule)", async () => {
    const { router, member } = scenario();
    const out = await call(
      router.listSystemDependencies,
      { systemId: "S1", direction: "both" },
      { context: member },
    );
    // S2 is not readable for the member (public, but no global rule): only
    // edges whose other endpoint is readable are listed.
    expect(out.dependencies.map((d) => d.id)).toEqual([]);
  });

  it("a global reader cannot read a team-private system's edges", async () => {
    const { router, globalReader } = scenario();
    await expect(
      call(
        router.listSystemDependencies,
        { systemId: "S3", direction: "both" },
        { context: globalReader },
      ),
    ).rejects.toThrow();
  });

  it("a global reader of a public system sees only edges to readable systems", async () => {
    const { router, globalReader } = scenario();
    const out = await call(
      router.listSystemDependencies,
      { systemId: "S1", direction: "both" },
      { context: globalReader },
    );
    expect(out.dependencies.map((d) => d.id)).toEqual(["e12"]);
  });

  it("a caller with neither a rule nor a role is refused", async () => {
    const { router, nobody } = scenario();
    await expect(
      call(
        router.listSystemDependencies,
        { systemId: "S1", direction: "both" },
        { context: nobody },
      ),
    ).rejects.toThrow();
  });
});

describe("dependency warnings never name an unreadable upstream", () => {
  it("getWarningsForSystem omits a team-private upstream for a global reader", async () => {
    const { router, globalReader } = scenario();
    const warning = await call(
      router.getWarningsForSystem,
      { systemId: "S1" },
      { context: globalReader },
    );
    const names = warning?.affectedUpstreams.map((u) => u.systemName) ?? [];
    expect(names).toEqual(["Payments"]);
    expect(JSON.stringify(warning)).not.toContain("Secret Ledger");
  });

  it("getBulkWarnings omits a team-private upstream for a global reader", async () => {
    const { router, globalReader } = scenario();
    const out = await call(
      router.getBulkWarnings,
      { systemIds: ["S1"] },
      { context: globalReader },
    );
    expect(JSON.stringify(out)).not.toContain("Secret Ledger");
    expect(out.warnings.S1?.affectedUpstreams.map((u) => u.systemId)).toEqual([
      "S2",
    ]);
  });

  it("a team member reads its system's warning (no global rule) without unreadable upstreams", async () => {
    const { router, member } = scenario();
    const warning = await call(
      router.getWarningsForSystem,
      { systemId: "S1" },
      { context: member },
    );
    // Neither upstream is readable for the member: no derived warning.
    expect(warning).toBeNull();
  });

  it("getWarningsForSystem refuses a caller with neither a rule nor a role", async () => {
    const { router, nobody } = scenario();
    await expect(
      call(router.getWarningsForSystem, { systemId: "S1" }, { context: nobody }),
    ).rejects.toThrow();
  });
});
