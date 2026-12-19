import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import {
  createInheritanceWorld,
  createMockRpcContext,
  PRIVATE_MARKER,
  teamRole,
} from "@checkstack/test-utils-backend";
import { healthCheckAccess, healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { createHealthCheckRouter } from "./router";
import { createStubHealthCheckCache } from "./cache-test-stub";

/**
 * Per-check visibility of the per-SYSTEM status reads. Their gate is `parent`
 * / `parentRecord` on `catalog.system`: it proves the caller may read the
 * SYSTEM, but says nothing about a health check a team marked private. Without
 * the handler-side filter every reader of the system received the private
 * check's name, id and status (also through the `healthcheck.checks` /
 * `healthSection` embed widgets, which read these procedures as the caller).
 *
 * Decision (the status-visibility rule, same as `status-run-scope.ts`): a check
 * is visible when the caller holds a team grant on it (inherited from a system
 * included) OR holds the global `healthcheck.status` rule and the check is not
 * team-private; a trusted service sees every check. The system-level ROLLUP
 * `status` deliberately still covers every check: it is a fact about a system
 * the caller may read, and it carries no check name or id.
 *
 * World: S1 has a team-1 Viewer; `c-pub` and `c-priv` are on S1; `c-priv` is
 * private to team-2.
 */

const SYSTEM = "S1";
const STATUS_RULES = [healthCheckAccess.status.qualifiedId, "catalog.system.read"];

function world() {
  const w = createInheritanceWorld({
    childType: healthCheckResourceTypes.configuration,
    kind: "operational",
  });
  w.setTeams({ userId: "member", teamIds: ["team-1"] });
  w.setTeams({ userId: "owner", teamIds: ["team-2"] });
  w.setTeams({ userId: "gina", teamIds: [] });
  w.setSystemTuples({
    systemId: SYSTEM,
    tuples: [teamRole({ teamId: "team-1", role: "viewer" })],
  });
  w.setLinks({ childId: "c-pub", systemIds: [SYSTEM] });
  w.setLinks({ childId: "c-priv", systemIds: [SYSTEM] });
  w.setChildTuples({
    childId: "c-priv",
    tuples: [PRIVATE_MARKER, teamRole({ teamId: "team-2", role: "viewer" })],
  });
  return w;
}

const checkStatus = (id: string) => ({
  configurationId: id,
  configurationName: `name-${id}`,
  status: "unhealthy" as const,
  runsConsidered: 3,
  sliceCount: 1,
  failingSliceCount: 1,
  slices: [],
});
const bothChecks = () => [checkStatus("c-pub"), checkStatus("c-priv")];
const rollup = () => ({
  status: "unhealthy" as const,
  evaluatedAt: new Date("2026-01-01T00:00:00Z"),
  checkStatuses: bothChecks(),
});
const runStats = {
  window: { start: "2026-01-01T00:00:00Z", end: "2026-01-02T00:00:00Z" },
  bucketIntervalSeconds: 3600,
  total: { runCount: 0, healthy: 0, degraded: 0, unhealthy: 0, uptimePct: 0 },
  buckets: [],
};
const overviewCheck = (id: string) => ({
  configurationId: id,
  configurationName: `name-${id}`,
  strategyId: "http",
  intervalSeconds: 60,
  enabled: true,
  paused: false,
  status: "unhealthy" as const,
  environmentIds: null,
  recentRuns: [],
  perEnvironment: [],
});
const association = (id: string) => ({
  configurationId: id,
  configurationName: `name-${id}`,
  enabled: true,
  recoverySeconds: null,
  includeLocal: true,
  retentionConfig: null,
  inheritedFields: [],
});

function buildRouter() {
  return createHealthCheckRouter({
    database: {} as never,
    registry: { getStrategy: mock(() => undefined) } as never,
    collectorRegistry: { getCollector: mock(() => undefined) } as never,
    getEmitHook: () => undefined,
    cache: createStubHealthCheckCache({
      read: mock(async () => rollup()),
      readBulk: mock(async () => ({ [SYSTEM]: rollup() })),
      readMatrix: mock(async () => ({
        [SYSTEM]: {
          status: "unhealthy" as const,
          checkStatuses: bothChecks(),
          environments: {
            "env-1": { status: "unhealthy" as const, checkStatuses: bothChecks() },
          },
        },
      })),
    }),
    settings: { get: mock(async () => undefined), set: mock(async () => {}) } as never,
    catalogClient: {} as never,
    maintenanceClient: {} as never,
    logger: {
      debug: mock(() => {}),
      info: mock(() => {}),
      warn: mock(() => {}),
      error: mock(() => {}),
    } as never,
    service: {
      getSystemHealthOverview: mock(async () => ({
        systemId: SYSTEM,
        checks: ["c-pub", "c-priv"].map((id) => overviewCheck(id)),
      })),
      getSystemCheckHeartbeats: mock(async () => ({
        "c-pub": runStats,
        "c-priv": runStats,
      })),
      getSystemAssociations: mock(async () => [
        association("c-pub"),
        association("c-priv"),
      ]),
    } as never,
  });
}

const range = {
  startDate: new Date("2026-01-01T00:00:00Z"),
  endDate: new Date("2026-01-02T00:00:00Z"),
};

type Visible = string[];

/** The check ids each per-system read hands back to `userId`. */
async function readAll({
  userId,
  rules,
}: {
  userId: string | "service";
  rules?: string[];
}): Promise<Record<string, Visible>> {
  const router = buildRouter();
  const w = world();
  const context =
    userId === "service"
      ? { ...createMockRpcContext({ user: { type: "service", pluginId: "x" } }), auth: w.auth }
      : w.caller({ userId, rules: rules ?? [], pluginId: "healthcheck" });
  const ids = (list: Array<{ configurationId: string }>) =>
    list.map((c) => c.configurationId).toSorted();

  const single = await call(router.getSystemHealthStatus, { systemId: SYSTEM }, { context });
  const bulk = await call(router.getBulkSystemHealthStatus, { systemIds: [SYSTEM] }, { context });
  const matrix = await call(router.getBulkSystemHealthMatrix, { systemIds: [SYSTEM] }, { context });
  const overview = await call(router.getSystemHealthOverview, { systemId: SYSTEM }, { context });
  const heartbeats = await call(
    router.getSystemCheckHeartbeats,
    { systemId: SYSTEM, ...range },
    { context },
  );
  const associations = await call(router.getSystemAssociations, { systemId: SYSTEM }, { context });
  return {
    getSystemHealthStatus: ids(single.checkStatuses),
    getBulkSystemHealthStatus: ids(bulk.statuses[SYSTEM]!.checkStatuses),
    matrixOverall: ids(matrix.statuses[SYSTEM]!.checkStatuses),
    matrixPerEnvironment: ids(matrix.statuses[SYSTEM]!.environments["env-1"]!.checkStatuses),
    getSystemHealthOverview: ids(overview.checks),
    getSystemCheckHeartbeats: Object.keys(heartbeats.checks).toSorted(),
    getSystemAssociations: ids(associations),
  };
}

const PUBLIC_ONLY = ["c-pub"];
const BOTH = ["c-priv", "c-pub"];

function expectEveryRead(actual: Record<string, Visible>, expected: Visible) {
  for (const [procedure, ids] of Object.entries(actual)) {
    expect({ procedure, ids }).toEqual({ procedure, ids: expected });
  }
}

describe("per-system status reads hide team-private checks", () => {
  it("a global status holder never sees a private check they hold no grant on", async () => {
    expectEveryRead(await readAll({ userId: "gina", rules: STATUS_RULES }), PUBLIC_ONLY);
  });

  it("the owning team of the private check sees it", async () => {
    expectEveryRead(await readAll({ userId: "owner", rules: STATUS_RULES }), BOTH);
  });

  it("a team grant on the system reaches its checks without any global rule", async () => {
    expectEveryRead(await readAll({ userId: "member" }), BOTH);
  });

  it("a trusted service sees every check", async () => {
    expectEveryRead(await readAll({ userId: "service" }), BOTH);
  });

  it("a caller with neither rule nor grant is refused at the system gate", async () => {
    await expect(readAll({ userId: "nobody" })).rejects.toThrow();
  });

  it("keeps the system rollup status while dropping the private check name", async () => {
    const router = buildRouter();
    const context = world().caller({ userId: "gina", rules: STATUS_RULES, pluginId: "healthcheck" });
    const bulk = await call(router.getBulkSystemHealthStatus, { systemIds: [SYSTEM] }, { context });
    expect(bulk.statuses[SYSTEM]!.status).toBe("unhealthy");
    expect(JSON.stringify(bulk)).not.toContain("c-priv");
    expect(JSON.stringify(bulk)).not.toContain("name-c-priv");
  });
});
