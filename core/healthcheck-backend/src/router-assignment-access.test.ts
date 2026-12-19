import { describe, it, expect, mock } from "bun:test";
import { createHealthCheckRouter } from "./router";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { RpcContext } from "@checkstack/backend-api";
import { call } from "@orpc/server";
import { createStubHealthCheckCache } from "./cache-test-stub";

/**
 * Router-level tests for the HANDLER-side authorization of the
 * configuration-centric assignment reads (`getConfigurationAssignments`) and
 * the relaxed single-configuration read (`getConfiguration`). Their contract
 * `access` is deliberately empty (see assignment-access.ts), so these tests
 * are the regression guard that the router actually enforces the rule.
 */

const passthroughCache = createStubHealthCheckCache();

const CONFIG_ID = "12345678-1234-4234-8234-123456789012";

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

const ASSIGNMENT_ROWS = [
  {
    systemId: "sys-1",
    enabled: true,
    stateThresholds: null,
    satelliteIds: null,
    environmentIds: null,
    includeLocal: true,
    notificationPolicy: null,
    recoverySeconds: null,
  },
  {
    systemId: "sys-2",
    enabled: false,
    stateThresholds: null,
    satelliteIds: ["sat-1"],
    environmentIds: [],
    includeLocal: false,
    notificationPolicy: null,
    recoverySeconds: null,
  },
];

/**
 * A DB serving the three selects these handlers issue, disambiguated by the
 * projected columns: `select()` (no projection) resolves the configuration
 * row; a projection containing `enabled` resolves the full assignment rows; a
 * projection of only `systemId` resolves the assigned-id list.
 */
function createReadOnlyDb({
  configRows = [CONFIG_ROW],
}: { configRows?: Array<typeof CONFIG_ROW> } = {}) {
  return {
    select: (projection?: Record<string, unknown>) => ({
      from: () => {
        const rows =
          projection === undefined
            ? configRows
            : "enabled" in projection
              ? ASSIGNMENT_ROWS
              : ASSIGNMENT_ROWS.map((row) => ({ systemId: row.systemId }));
        return Object.assign(Promise.resolve(rows), {
          where: () => Promise.resolve(rows),
        });
      },
    }),
  };
}

function buildRouter({
  configRows,
}: { configRows?: Array<typeof CONFIG_ROW> } = {}) {
  return createHealthCheckRouter({
    database: createReadOnlyDb({ configRows }) as never,
    registry: { getStrategy: mock(() => undefined) } as never,
    collectorRegistry: { getCollector: mock(() => undefined) } as never,
    getEmitHook: () => undefined,
    cache: passthroughCache,
    settings: {
      get: mock(async () => undefined),
      set: mock(async () => {}),
    } as never,
    catalogClient: {
      listSystems: mock(async () => ({
        systems: [
          { id: "sys-1", name: "Payments" },
          { id: "sys-2", name: "Checkout" },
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

const teamUser = {
  type: "user" as const,
  id: "team-user",
  accessRules: [] as string[],
};

/** An auth override where the caller holds the given grants and nothing else. */
function authOverride({
  configGrant,
  readableSystemIds,
}: {
  configGrant: boolean;
  readableSystemIds: string[];
}): Partial<RpcContext> {
  return {
    auth: {
      check: mock(async ({ objectType }: { objectType: string }) => ({
        hasAccess: objectType === "healthcheck.healthcheck" && configGrant,
      })),
      listAccessibleObjectIds: mock(
        async ({ objectIds }: { objectIds: string[] }) =>
          objectIds.filter((id) => readableSystemIds.includes(id)),
      ),
    } as unknown as RpcContext["auth"],
  };
}

describe("getConfigurationAssignments authorization", () => {
  it("global configuration.read sees every row with resolved system names", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: {
        type: "user",
        id: "global-reader",
        accessRules: ["healthcheck.healthcheck.read"],
      },
    });

    const rows = await call(
      router.getConfigurationAssignments,
      { configurationId: CONFIG_ID },
      { context },
    );

    expect(rows.map((r) => r.systemName).toSorted()).toEqual([
      "Checkout",
      "Payments",
    ]);
    // null environmentIds (= all envs) must survive the trip untouched.
    expect(rows.find((r) => r.systemId === "sys-1")?.environmentIds).toBeNull();
    expect(rows.find((r) => r.systemId === "sys-2")?.environmentIds).toEqual(
      [],
    );
  });

  it("a team grant on the CONFIGURATION sees every row", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...authOverride({ configGrant: true, readableSystemIds: [] }),
    });

    const rows = await call(
      router.getConfigurationAssignments,
      { configurationId: CONFIG_ID },
      { context },
    );
    expect(rows).toHaveLength(2);
  });

  it("a system-only caller sees ONLY their systems' rows", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...authOverride({ configGrant: false, readableSystemIds: ["sys-2"] }),
    });

    const rows = await call(
      router.getConfigurationAssignments,
      { configurationId: CONFIG_ID },
      { context },
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].systemId).toBe("sys-2");
    expect(rows[0].systemName).toBe("Checkout");
  });

  it("a caller with no grant of either kind is FORBIDDEN", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...authOverride({ configGrant: false, readableSystemIds: [] }),
    });

    await expect(
      call(
        router.getConfigurationAssignments,
        { configurationId: CONFIG_ID },
        { context },
      ),
    ).rejects.toThrow(/FORBIDDEN|read access/i);
  });
});

describe("getConfiguration relaxed authorization", () => {
  it("a team grant on the configuration reads it", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...authOverride({ configGrant: true, readableSystemIds: [] }),
    });

    const config = await call(
      router.getConfiguration,
      { id: CONFIG_ID },
      { context },
    );
    expect(config?.name).toBe("Payments API root");
  });

  it("a reader of an ASSIGNED system reads it", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...authOverride({ configGrant: false, readableSystemIds: ["sys-1"] }),
    });

    const config = await call(
      router.getConfiguration,
      { id: CONFIG_ID },
      { context },
    );
    expect(config?.name).toBe("Payments API root");
  });

  it("a missing id returns an explicit null (not an empty body)", async () => {
    const router = buildRouter({ configRows: [] });
    const context = createMockRpcContext({
      user: teamUser,
      ...authOverride({ configGrant: true, readableSystemIds: ["sys-1"] }),
    });

    const config = await call(
      router.getConfiguration,
      { id: "missing-config" },
      { context },
    );
    expect(config).toBeNull();
  });

  it("an unrelated caller gets the same `null` as a missing id (no existence leak)", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...authOverride({ configGrant: false, readableSystemIds: [] }),
    });

    const config = await call(
      router.getConfiguration,
      { id: CONFIG_ID },
      { context },
    );
    expect(config).toBeNull();
  });
});

/**
 * Auth override for the WRITE paths: every middleware instance check passes
 * and the caller holds a team grant on the configuration iff `configGrant`.
 */
function writeAuthOverride({
  configGrant,
}: {
  configGrant: boolean;
}): Partial<RpcContext> {
  return {
    auth: {
      // The middleware's own instance checks pass (it qualifies types with the
      // mock context's plugin id); only the handler-side configuration grant
      // lookup is decided by `configGrant`.
      check: mock(async ({ objectType }: { objectType: string }) => ({
        hasAccess: objectType !== "healthcheck.healthcheck" || configGrant,
      })),
      authorizeCreate: mock(async () => ({
        ownerTeamId: null,
        isPrivate: false,
      })),
      listAccessibleObjectIds: mock(
        async ({ objectIds }: { objectIds: string[] }) => objectIds,
      ),
      hasAnyTypeGrant: mock(async () => ({ hasGrant: true })),
      hasCreateCapability: mock(async () => ({ hasCapability: true })),
    } as unknown as RpcContext["auth"],
  };
}

describe("associateSystem attaches only configurations the caller can read", () => {
  it("a system manager WITHOUT access to the configuration is FORBIDDEN", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...writeAuthOverride({ configGrant: false }),
    });

    await expect(
      call(
        router.associateSystem,
        {
          systemId: "sys-new",
          body: { configurationId: CONFIG_ID, enabled: true },
        },
        { context },
      ),
    ).rejects.toThrow(/read access to the configuration/i);
  });
});

describe("secret references need global manage or secrets.secret-reference.operate", () => {
  it("updateConfiguration rejects a NEWLY added reference from a team-scoped manager", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...writeAuthOverride({ configGrant: true }),
    });

    await expect(
      call(
        router.updateConfiguration,
        {
          id: CONFIG_ID,
          body: {
            config: {
              url: "https://api.example.com/healthz",
              authToken: "${{ secrets.PROD_DB_PASSWORD }}",
            },
          },
        },
        { context },
      ),
    ).rejects.toThrow(/PROD_DB_PASSWORD/);
  });

  it("createConfiguration rejects a secretEnv reference from a team-scoped creator", async () => {
    const router = buildRouter();
    const context = createMockRpcContext({
      user: teamUser,
      ...writeAuthOverride({ configGrant: true }),
    });

    await expect(
      call(
        router.createConfiguration,
        {
          name: "exfil",
          strategyId: "healthcheck-script.script",
          config: {},
          intervalSeconds: 60,
          collectors: [
            {
              id: "c1",
              collectorId: "healthcheck-script.inline",
              config: { secretEnv: { T: "PROD_DB_PASSWORD" } },
              assertions: [],
            },
          ],
        },
        { context },
      ),
    ).rejects.toThrow(/PROD_DB_PASSWORD/);
  });
});
