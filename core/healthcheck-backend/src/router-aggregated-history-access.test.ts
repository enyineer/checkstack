import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { RpcContext } from "@checkstack/backend-api";
import { createHealthCheckRouter } from "./router";
import { createStubHealthCheckCache } from "./cache-test-stub";

/**
 * `getAggregatedHistory` is scoped on its SYSTEM (`parent: catalog.system`),
 * like every other per-system status read. It used to declare
 * `{ by: "id", idParam: "configurationId" }` under the standalone
 * `healthcheck.status` rule, which checked configuration ids against
 * `healthcheck.healthcheck.status` - a type no grant is ever keyed on - so a
 * team-grant holder was refused and a team-private system was never consulted.
 * These run the real contract middleware (the router is built with it).
 */

const SYSTEM_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_SYSTEM_ID = "22222222-2222-4222-8222-222222222222";
const CONFIG_ID = "33333333-3333-4333-8333-333333333333";

const input = (systemId: string) => ({
  systemId,
  configurationId: CONFIG_ID,
  startDate: new Date("2026-01-01T00:00:00Z"),
  endDate: new Date("2026-01-02T00:00:00Z"),
  targetPoints: 10,
});

function buildRouter() {
  const getAggregatedHistory = mock(async () => ({
    buckets: [],
    bucketIntervalSeconds: 3600,
  }));
  const router = createHealthCheckRouter({
    database: {} as never,
    registry: { getStrategy: mock(() => undefined) } as never,
    collectorRegistry: { getCollector: mock(() => undefined) } as never,
    getEmitHook: () => undefined,
    cache: createStubHealthCheckCache(),
    settings: { get: mock(async () => undefined), set: mock(async () => {}) } as never,
    catalogClient: {} as never,
    maintenanceClient: {} as never,
    logger: {
      debug: mock(() => {}),
      info: mock(() => {}),
      warn: mock(() => {}),
      error: mock(() => {}),
    } as never,
    service: { getAggregatedHistory } as never,
  });
  return { router, getAggregatedHistory };
}

/**
 * The caller holds team grants on `grantedSystems` (and on `grantedConfigs`),
 * and `privateConfigs` are team-private.
 */
function auth({
  grantedSystems,
  privateConfigs = [],
  grantedConfigs = [],
}: {
  grantedSystems: string[];
  privateConfigs?: string[];
  grantedConfigs?: string[];
}): Partial<RpcContext> {
  const canRead = ({
    objectType,
    objectId,
    hasGlobalAccess,
  }: {
    objectType: string;
    objectId: string;
    hasGlobalAccess?: boolean;
  }) => {
    if (objectType === "catalog.system") {
      return grantedSystems.includes(objectId) || hasGlobalAccess === true;
    }
    if (objectType === "healthcheck.healthcheck") {
      if (grantedConfigs.includes(objectId)) return true;
      return hasGlobalAccess === true && !privateConfigs.includes(objectId);
    }
    return false;
  };
  return {
    auth: {
      check: mock(
        async (args: { objectType: string; objectId: string; hasGlobalAccess?: boolean }) => ({
          hasAccess: canRead(args),
        }),
      ),
      listAccessibleObjectIds: mock(
        async (args: { objectType: string; objectIds: string[]; hasGlobalAccess?: boolean }) =>
          args.objectIds.filter((objectId) => canRead({ ...args, objectId })),
      ),
      filterPublicObjectIds: mock(
        async (args: { objectType: string; objectIds: string[] }) =>
          args.objectType === "healthcheck.healthcheck"
            ? args.objectIds.filter((id) => !privateConfigs.includes(id))
            : args.objectIds,
      ),
      hasAnyTypeGrant: mock(async ({ objectType }: { objectType: string }) => ({
        hasGrant:
          objectType === "catalog.system"
            ? grantedSystems.length > 0
            : grantedConfigs.length > 0,
      })),
    } as unknown as RpcContext["auth"],
  };
}

const teamUser = { type: "user" as const, id: "team-user", accessRules: [] as string[] };
const globalUser = {
  type: "user" as const,
  id: "global-user",
  accessRules: ["healthcheck.healthcheck.status.read", "catalog.system.read"],
};

describe("getAggregatedHistory authorization (parent: catalog.system)", () => {
  it("a team-grant holder on the system reads it without any global rule", async () => {
    const { router, getAggregatedHistory } = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...auth({ grantedSystems: [SYSTEM_ID] }),
    });
    const result = await call(router.getAggregatedHistory, input(SYSTEM_ID), { context });
    expect(result.bucketIntervalSeconds).toBe(3600);
    expect(getAggregatedHistory).toHaveBeenCalledTimes(1);
  });

  it("a team-grant holder is refused on a system they hold no grant on", async () => {
    const { router, getAggregatedHistory } = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...auth({ grantedSystems: [SYSTEM_ID] }),
    });
    await expect(
      call(router.getAggregatedHistory, input(OTHER_SYSTEM_ID), { context }),
    ).rejects.toThrow();
    expect(getAggregatedHistory).not.toHaveBeenCalled();
  });

  it("a global holder reads a readable system", async () => {
    const { router } = buildRouter();
    const context = createMockRpcContext({
      user: globalUser,
      ...auth({ grantedSystems: [] }),
    });
    const result = await call(router.getAggregatedHistory, input(SYSTEM_ID), { context });
    expect(result.buckets).toEqual([]);
  });

  it("a team-private configuration needs a grant on it (the runHistory row rule)", async () => {
    const denied = buildRouter();
    await expect(
      call(denied.router.getAggregatedHistory, input(SYSTEM_ID), {
        context: createMockRpcContext({
          user: globalUser,
          ...auth({ grantedSystems: [], privateConfigs: [CONFIG_ID] }),
        }),
      }),
    ).rejects.toThrow(/Access denied to this health check's history/);
    expect(denied.getAggregatedHistory).not.toHaveBeenCalled();

    const granted = buildRouter();
    await call(granted.router.getAggregatedHistory, input(SYSTEM_ID), {
      context: createMockRpcContext({
        user: teamUser,
        ...auth({
          grantedSystems: [SYSTEM_ID],
          privateConfigs: [CONFIG_ID],
          grantedConfigs: [CONFIG_ID],
        }),
      }),
    });
    expect(granted.getAggregatedHistory).toHaveBeenCalledTimes(1);
  });
});
