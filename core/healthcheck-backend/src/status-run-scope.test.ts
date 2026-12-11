import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { AuthService, AuthUser, RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  decideStatusRunScope,
  resolveStatusRunFacts,
  statusRunScopeAllows,
  type StatusRunFacts,
} from "./status-run-scope";
import { createHealthCheckRouter } from "./router";
import { createStubHealthCheckCache } from "./cache-test-stub";
import { summarizeRuns } from "./run-stats.logic";

/**
 * Behavioural drift guard for the HANDLER-enforced authorization of the
 * cross-cutting status run reads (`getHistory` / runHistory, `getRunStats` /
 * runStats). Their contract has `access: []` and an `accessNote`; these tests
 * pin exactly what the note claims, per principal: a global
 * `healthcheck.status` holder, a team grant on a system, a team grant on a
 * check, neither, a service and an anonymous visitor.
 */

const STATUS = "healthcheck.healthcheck.status.read";
const SYSTEM_READ = "catalog.system.read";

const facts = (over: Partial<StatusRunFacts>): StatusRunFacts => ({
  principal: "member",
  hasStatusRule: false,
  hasSystemReadRule: false,
  hasAnyGrant: false,
  requestedSystemId: undefined,
  candidateSystemIds: ["s1", "s2", "sp"],
  candidateConfigurationIds: ["c1", "c2", "cp"],
  grantedSystemIds: [],
  grantedConfigurationIds: [],
  // `sp` / `cp` are team-private.
  publicSystemIds: ["s1", "s2"],
  publicConfigurationIds: ["c1", "c2"],
  ...over,
});

const allows = (scope: ReturnType<typeof decideStatusRunScope>, systemId: string, configurationId: string) =>
  statusRunScopeAllows({ scope, systemId, configurationId });

describe("decideStatusRunScope (pure)", () => {
  it("service: unrestricted", () => {
    expect(decideStatusRunScope(facts({ principal: "service" }))).toEqual({ kind: "unrestricted" });
  });

  it("global status + system read holder: public rows, never a private system or check", () => {
    const scope = decideStatusRunScope(facts({ hasStatusRule: true, hasSystemReadRule: true }));
    expect(scope.kind).toBe("scoped");
    expect(allows(scope, "s1", "c1")).toBe(true);
    expect(allows(scope, "s2", "c2")).toBe(true);
    expect(allows(scope, "sp", "c1")).toBe(false);
    expect(allows(scope, "s1", "cp")).toBe(false);
  });

  it("global holder with grants on the private ones: unrestricted", () => {
    expect(
      decideStatusRunScope(
        facts({
          hasStatusRule: true,
          hasSystemReadRule: true,
          grantedSystemIds: ["sp"],
          grantedConfigurationIds: ["cp"],
        }),
      ),
    ).toEqual({ kind: "unrestricted" });
  });

  it("team grant on a system, no global rule: that system's rows (not a private check)", () => {
    const scope = decideStatusRunScope(
      facts({ hasAnyGrant: true, grantedSystemIds: ["sp"] }),
    );
    expect(allows(scope, "sp", "c1")).toBe(true);
    expect(allows(scope, "sp", "cp")).toBe(false);
    expect(allows(scope, "s1", "c1")).toBe(false);
  });

  it("team grant on a check, no global rule: that check's rows on readable systems", () => {
    const scope = decideStatusRunScope(
      facts({ hasAnyGrant: true, hasSystemReadRule: true, grantedConfigurationIds: ["cp"] }),
    );
    expect(allows(scope, "s1", "cp")).toBe(true);
    expect(allows(scope, "sp", "cp")).toBe(false);
    expect(allows(scope, "s1", "c1")).toBe(false);
  });

  it("neither the rule nor any grant: denied (cross-cutting and with a systemId)", () => {
    expect(decideStatusRunScope(facts({ hasSystemReadRule: true }))).toEqual({ kind: "deny" });
    expect(
      decideStatusRunScope(facts({ hasSystemReadRule: true, requestedSystemId: "s1", candidateSystemIds: ["s1"] })),
    ).toEqual({ kind: "deny" });
  });

  it("a grant elsewhere but none on the requested system: denied (parent semantics)", () => {
    expect(
      decideStatusRunScope(
        facts({
          hasAnyGrant: true,
          requestedSystemId: "s1",
          candidateSystemIds: ["s1"],
          grantedSystemIds: [],
        }),
      ),
    ).toEqual({ kind: "deny" });
  });

  it("status holder on a private system without a grant: denied; with read: allowed", () => {
    expect(
      decideStatusRunScope(
        facts({ hasStatusRule: true, hasSystemReadRule: true, requestedSystemId: "sp", candidateSystemIds: ["sp"] }),
      ),
    ).toEqual({ kind: "deny" });
    expect(
      decideStatusRunScope(
        facts({ hasStatusRule: true, hasSystemReadRule: false, requestedSystemId: "s1", candidateSystemIds: ["s1"] }),
      ),
    ).toEqual({ kind: "deny" });
    expect(
      decideStatusRunScope(
        facts({ hasStatusRule: true, hasSystemReadRule: true, requestedSystemId: "s1", candidateSystemIds: ["s1"] }),
      ).kind,
    ).not.toBe("deny");
  });

  it("anonymous: the Anonymous role's rules on public rows only, else denied", () => {
    const scope = decideStatusRunScope(
      facts({ principal: "anonymous", hasStatusRule: true, hasSystemReadRule: true }),
    );
    expect(allows(scope, "s1", "c1")).toBe(true);
    expect(allows(scope, "sp", "c1")).toBe(false);
    expect(decideStatusRunScope(facts({ principal: "anonymous", hasSystemReadRule: true }))).toEqual({
      kind: "deny",
    });
  });
});

// ─── Facts resolution and the router (real contract middleware) ────────────

const PRIVATE: Record<string, string[]> = {
  "catalog.system": ["sp"],
  "healthcheck.healthcheck": ["cp"],
};

const fakeAuth = ({
  granted = [],
  anonymousRules = [],
  fail = false,
}: {
  granted?: string[];
  anonymousRules?: string[];
  fail?: boolean;
}): AuthService =>
  ({
    getAnonymousAccessRules: async () => anonymousRules,
    listAccessibleObjectIds: async ({ objectIds }: { objectIds: string[] }) => {
      if (fail) throw new Error("auth down");
      return objectIds.filter((id) => granted.includes(id));
    },
    filterPublicObjectIds: async ({ objectType, objectIds }: { objectType: string; objectIds: string[] }) => {
      if (fail) throw new Error("auth down");
      return objectIds.filter((id) => !(PRIVATE[objectType] ?? []).includes(id));
    },
    hasAnyTypeGrant: async ({ objectType }: { objectType: string }) => {
      if (fail) throw new Error("auth down");
      const ids = objectType === "catalog.system" ? ["s1", "s2", "sp"] : ["c1", "c2", "cp"];
      return { hasGrant: ids.some((id) => granted.includes(id)) };
    },
    check: async () => ({ hasAccess: false }),
  }) as unknown as AuthService;

const member = (accessRules: string[]): AuthUser => ({ type: "user", id: "u1", accessRules });

describe("resolveStatusRunFacts", () => {
  const base = { candidateSystemIds: ["s1", "sp"], candidateConfigurationIds: ["c1", "cp"], requestedSystemId: undefined };

  it("reads grants without the global path, privacy markers and the caller's rules", async () => {
    const result = await resolveStatusRunFacts({
      ...base,
      auth: fakeAuth({ granted: ["sp"] }),
      user: member([SYSTEM_READ]),
    });
    expect(result).toMatchObject({
      principal: "member",
      hasStatusRule: false,
      hasSystemReadRule: true,
      hasAnyGrant: true,
      grantedSystemIds: ["sp"],
      grantedConfigurationIds: [],
      publicSystemIds: ["s1"],
      publicConfigurationIds: ["c1"],
    });
  });

  it("anonymous callers use the Anonymous role and hold no grants", async () => {
    const result = await resolveStatusRunFacts({
      ...base,
      auth: fakeAuth({ granted: ["sp"], anonymousRules: [STATUS] }),
      user: undefined,
    });
    expect(result).toMatchObject({ principal: "anonymous", hasStatusRule: true, grantedSystemIds: [], hasAnyGrant: false });
  });

  it("fails closed when auth is down", async () => {
    const result = await resolveStatusRunFacts({
      ...base,
      auth: fakeAuth({ fail: true }),
      user: member([STATUS, SYSTEM_READ]),
    });
    expect(result).toMatchObject({ grantedSystemIds: [], publicSystemIds: [], hasAnyGrant: false });
    expect(decideStatusRunScope(result)).toEqual({ kind: "scoped", clauses: [] });
  });
});

function buildRouter() {
  const getHistory = mock(async (_props: { scope?: unknown }) => ({ runs: [], total: 0 }));
  const getRunStats = mock(async (_props: { scope?: unknown }) =>
    summarizeRuns({ runs: [], startDate: statsInput.startDate, endDate: statsInput.endDate, maxBuckets: 24 }),
  );
  const router = createHealthCheckRouter({
    database: {} as never,
    registry: { getStrategy: mock(() => undefined) } as never,
    collectorRegistry: { getCollector: mock(() => undefined) } as never,
    getEmitHook: () => undefined,
    cache: createStubHealthCheckCache(),
    settings: { get: mock(async () => undefined), set: mock(async () => {}) } as never,
    catalogClient: {} as never,
    maintenanceClient: {} as never,
    logger: { debug: mock(() => {}), info: mock(() => {}), warn: mock(() => {}), error: mock(() => {}) } as never,
    service: {
      getHistory,
      getRunStats,
      getRunSystemIds: async () => ["s1", "s2", "sp"],
      getConfigurationIds: async () => ["c1", "c2", "cp"],
    } as never,
  });
  return { router, getHistory, getRunStats };
}

const historyInput = { sortOrder: "desc" as const, limit: 10, offset: 0 };
const statsInput = {
  startDate: new Date("2026-01-01T00:00:00Z"),
  endDate: new Date("2026-01-02T00:00:00Z"),
};

const ctx = ({ user, auth }: { user: AuthUser | undefined; auth: AuthService }) =>
  createMockRpcContext({ user, auth } as Partial<RpcContext>);

describe("getHistory / getRunStats through the router (per principal)", () => {
  it("a team-grant holder on a system without the global rule is NOT refused (was 403 under by: global)", async () => {
    const { router, getHistory, getRunStats } = buildRouter();
    const context = ctx({ user: member([]), auth: fakeAuth({ granted: ["sp"] }) });
    await call(router.getHistory, historyInput, { context });
    await call(router.getRunStats, statsInput, { context });
    expect(getHistory.mock.calls[0]?.[0].scope).toEqual([
      { systemIds: ["sp"], configurationIds: ["c1", "c2"] },
    ]);
    expect(getRunStats).toHaveBeenCalledTimes(1);
    // With the granted systemId too.
    await call(router.getHistory, { ...historyInput, systemId: "sp" }, { context });
    expect(getHistory).toHaveBeenCalledTimes(2);
  });

  it("a team-grant holder on a check sees that check's rows", async () => {
    const { router, getHistory } = buildRouter();
    const context = ctx({ user: member([SYSTEM_READ]), auth: fakeAuth({ granted: ["cp"] }) });
    await call(router.getHistory, historyInput, { context });
    expect(getHistory.mock.calls[0]?.[0].scope).toEqual([{ systemIds: ["s1", "s2"], configurationIds: ["cp"] }]);
  });

  it("a global holder gets public rows", async () => {
    const { router, getHistory } = buildRouter();
    const context = ctx({ user: member([STATUS, SYSTEM_READ]), auth: fakeAuth({}) });
    await call(router.getHistory, historyInput, { context });
    expect(getHistory.mock.calls[0]?.[0].scope).toEqual([
      { systemIds: ["s1", "s2"], configurationIds: ["c1", "c2"] },
    ]);
  });

  it("neither the rule nor any grant: 403 on both reads", async () => {
    const { router, getHistory, getRunStats } = buildRouter();
    const context = ctx({ user: member([SYSTEM_READ]), auth: fakeAuth({}) });
    await expect(call(router.getHistory, historyInput, { context })).rejects.toThrow(/team grant/);
    await expect(call(router.getRunStats, statsInput, { context })).rejects.toThrow(/team grant/);
    expect(getHistory).not.toHaveBeenCalled();
    expect(getRunStats).not.toHaveBeenCalled();
  });

  it("a team-grant holder asking for a system they cannot read: 403", async () => {
    const { router } = buildRouter();
    const context = ctx({ user: member([]), auth: fakeAuth({ granted: ["sp"] }) });
    await expect(call(router.getHistory, { ...historyInput, systemId: "s1" }, { context })).rejects.toThrow();
  });

  it("a service reads unrestricted", async () => {
    const { router, getHistory } = buildRouter();
    const context = ctx({
      user: { type: "service", pluginId: "dashboards" } as AuthUser,
      auth: fakeAuth({}),
    });
    await call(router.getHistory, historyInput, { context });
    expect(getHistory.mock.calls[0]?.[0].scope).toBeUndefined();
  });

  it("anonymous: allowed with the status rule in the Anonymous role, else 403", async () => {
    const allowed = buildRouter();
    await call(allowed.router.getHistory, historyInput, {
      context: ctx({ user: undefined, auth: fakeAuth({ anonymousRules: [STATUS, SYSTEM_READ] }) }),
    });
    expect(allowed.getHistory.mock.calls[0]?.[0].scope).toEqual([
      { systemIds: ["s1", "s2"], configurationIds: ["c1", "c2"] },
    ]);

    const denied = buildRouter();
    await expect(
      call(denied.router.getHistory, historyInput, {
        context: ctx({ user: undefined, auth: fakeAuth({ anonymousRules: [SYSTEM_READ] }) }),
      }),
    ).rejects.toThrow();
  });
});
