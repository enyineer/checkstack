import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createRouter } from "./router";
import type { AnomalyService } from "./service";
import type { AnomalyRouterCache } from "./router-cache";

/**
 * Anomalies are system-attached data: feed reads only cover systems the caller
 * can READ (a team-private system stays hidden from non-members), and a named
 * system the caller cannot read is a 403.
 */

const READ_RULES = ["anomaly.anomaly_feed.read", "catalog.system.read"];

function build({ readable }: { readable: string[] }) {
  const getAnomalies = mock(async (_params: unknown) => []);
  const listAnomaliesPage = mock(async (_params: unknown) => ({
    items: [],
    nextCursor: null,
  }));
  const getAnomalyCounts = mock(async (_params: unknown) => ({
    active: 0,
    suspicious: 0,
    suppressed: 0,
  }));
  const getAnomalyBaselines = mock(async (_params: unknown) => []);
  const service = {
    listAnomalySystemIds: async () => ["sys-a", "sys-private"],
    getAnomalies,
    listAnomaliesPage,
    getAnomalyCounts,
    getAnomalyBaselines,
  } as unknown as AnomalyService;
  const cache = {
    wrapAnomalies: (_input: unknown, loader: () => Promise<unknown>) => loader(),
    wrapBaselines: (_input: unknown, loader: () => Promise<unknown>) => loader(),
  } as unknown as AnomalyRouterCache;
  const router = createRouter(service, createMockRpcContext().logger, cache);
  const context = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "anomaly" }),
    user: { type: "user", id: "u1", accessRules: READ_RULES },
    auth: {
      ...createMockRpcContext().auth,
      // sys-private is hidden from this (non-member) caller.
      listAccessibleObjectIds: mock(
        async (params: { objectIds: string[] }) =>
          params.objectIds.filter((id) => readable.includes(id)),
      ),
    },
  });
  return {
    router,
    context,
    getAnomalies,
    listAnomaliesPage,
    getAnomalyCounts,
    getAnomalyBaselines,
  };
}

describe("anomaly feed read scope", () => {
  it("getAnomalies without a system only queries readable systems", async () => {
    const { router, context, getAnomalies } = build({ readable: ["sys-a"] });
    await call(router.getAnomalies, {}, { context });
    expect(getAnomalies.mock.calls[0]?.[0]).toMatchObject({
      systemIds: ["sys-a"],
    });
  });

  it("getAnomalies for a private system is denied to a non-member", async () => {
    const { router, context, getAnomalies } = build({ readable: ["sys-a"] });
    await expect(
      call(router.getAnomalies, { systemId: "sys-private" }, { context }),
    ).rejects.toThrow("Access denied");
    expect(getAnomalies).not.toHaveBeenCalled();
  });

  it("getAnomalies for a readable system is allowed (and not rescoped)", async () => {
    const { router, context, getAnomalies } = build({ readable: ["sys-a"] });
    await call(router.getAnomalies, { systemId: "sys-a" }, { context });
    expect(getAnomalies.mock.calls[0]?.[0]).toMatchObject({
      systemId: "sys-a",
    });
  });

  it("a caller who can read every system is not restricted (shared cache key)", async () => {
    const { router, context, getAnomalies } = build({
      readable: ["sys-a", "sys-private"],
    });
    await call(router.getAnomalies, {}, { context });
    expect(
      (getAnomalies.mock.calls[0]?.[0] as { systemIds?: string[] }).systemIds,
    ).toBeUndefined();
  });

  it("listAnomaliesPage drops a private system even when it is named", async () => {
    const { router, context, listAnomaliesPage } = build({
      readable: ["sys-a"],
    });
    await call(
      router.listAnomaliesPage,
      { systemIds: ["sys-a", "sys-private"], limit: 10 },
      { context },
    );
    expect(listAnomaliesPage.mock.calls[0]?.[0]).toMatchObject({
      systemIds: ["sys-a"],
    });
  });

  it("getAnomalyCounts counts only readable systems", async () => {
    const { router, context, getAnomalyCounts } = build({ readable: ["sys-a"] });
    await call(router.getAnomalyCounts, {}, { context });
    expect(getAnomalyCounts.mock.calls[0]?.[0]).toEqual({
      systemIds: ["sys-a"],
    });
  });

  it("getAnomalyBaselines is denied for a private system", async () => {
    const { router, context, getAnomalyBaselines } = build({
      readable: ["sys-a"],
    });
    await expect(
      call(
        router.getAnomalyBaselines,
        { systemId: "sys-private", configurationId: "cfg" },
        { context },
      ),
    ).rejects.toThrow("Access denied");
    expect(getAnomalyBaselines).not.toHaveBeenCalled();
  });

  it("without the global anomaly read rule the feature is denied (the rule still applies)", async () => {
    const { router, context } = build({ readable: ["sys-a"] });
    const noRule = {
      ...context,
      user: { type: "user" as const, id: "u1", accessRules: ["catalog.system.read"] },
    };
    await expect(call(router.getAnomalies, {}, { context: noRule })).rejects.toThrow(
      "Missing access",
    );
  });
});

describe("anomaly suppression is system-scoped", () => {
  function buildWrite({ granted }: { granted: boolean }) {
    const suppressAnomaly = mock(async () => true);
    const router = createRouter(
      { suppressAnomaly } as unknown as AnomalyService,
      createMockRpcContext().logger,
      { invalidateAnomalies: async () => {} } as unknown as AnomalyRouterCache,
    );
    const base = createMockRpcContext();
    const context = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "anomaly" }),
      user: { type: "user", id: "u1", accessRules: [] },
      auth: { ...base.auth, check: mock(async () => ({ hasAccess: granted })) },
    });
    return { router, context, suppressAnomaly };
  }

  it("a team manager of the system may suppress without any global rule", async () => {
    const { router, context, suppressAnomaly } = buildWrite({ granted: true });
    await call(
      router.suppressAnomaly,
      { systemId: "sys-1", anomalyId: "a-1" },
      { context },
    );
    expect(suppressAnomaly).toHaveBeenCalled();
  });

  it("an operate-rule holder who can read the system may suppress without any manage grant", async () => {
    const { router, context, suppressAnomaly } = buildWrite({ granted: false });
    const operator = {
      ...context,
      user: {
        type: "user" as const,
        id: "u1",
        accessRules: ["anomaly.anomaly_feed.operate", "catalog.system.read"],
      },
      auth: {
        ...context.auth,
        // Read access to the system via the global rule (no team grant).
        check: mock(async ({ hasGlobalAccess }: { hasGlobalAccess: boolean }) => ({
          hasAccess: hasGlobalAccess,
        })),
      },
    };
    await call(
      router.suppressAnomaly,
      { systemId: "sys-1", anomalyId: "a-1" },
      { context: operator },
    );
    expect(suppressAnomaly).toHaveBeenCalled();
  });

  it("a caller with neither a global rule nor a grant on the system is denied", async () => {
    const { router, context, suppressAnomaly } = buildWrite({ granted: false });
    await expect(
      call(
        router.suppressAnomaly,
        { systemId: "sys-1", anomalyId: "a-1" },
        { context },
      ),
    ).rejects.toThrow("Missing access: anomaly.anomaly_feed.operate");
    expect(suppressAnomaly).not.toHaveBeenCalled();
  });
});
