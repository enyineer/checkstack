import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import { filterIdsByReadScope, type ReadScope, testPluginMetadata } from "@checkstack/common";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createRouter } from "./router";

/**
 * `listMaintenances` pagination. The handler passes the caller's read scope into
 * the service query (`listMaintenancePage`), which filters BEFORE limit/offset, so
 * `total` and every page count only READABLE rows. These tests drive the REAL
 * router through `call` (including the auth middleware that resolves the scope)
 * against an in-memory table whose `listMaintenancePage` applies the scope the way
 * the SQL predicate does, for each kind of principal.
 */

interface Row {
  id: string;
  title: string;
  status: string;
  suppressNotifications: boolean;
  startAt: Date;
  endAt: Date;
  systemIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

/** 200 maintenances, latest start first (m-0 starts last). */
const TABLE: Row[] = Array.from({ length: 200 }, (_, i) => ({
  id: `m-${i}`,
  title: `Maintenance ${i}`,
  status: "scheduled",
  suppressNotifications: false,
  startAt: new Date(2026, 0, 1, 0, 0, 200 - i),
  endAt: new Date(2026, 0, 2),
  systemIds: ["sys-1"],
  createdAt: new Date(2026, 0, 1),
  updatedAt: new Date(2026, 0, 1),
}));

function buildRouter() {
  const listMaintenancePage = mock(
    async ({
      scope,
      limit,
      offset,
    }: {
      scope: ReadScope;
      limit: number;
      offset: number;
    }) => {
      const readable = new Set(
        filterIdsByReadScope({ scope, ids: TABLE.map((r) => r.id) }),
      );
      const rows = TABLE.filter((r) => readable.has(r.id));
      return { items: rows.slice(offset, offset + limit), total: rows.length };
    },
  );

  const router = createRouter({
    service: { listMaintenancePage } as unknown as Parameters<
      typeof createRouter
    >[0]["service"],
    signalService: {} as never,
    catalogClient: {} as never,
    notificationClient: {} as never,
    authClient: {} as never,
    logger: createMockRpcContext().logger,
    cache: {} as never,
    entityHandle: {} as never,
  });
  return { router, listMaintenancePage };
}

/** A caller holding no global rule, scoped by team grants to `granted`. */
function teamScopedContext(granted: Set<string>): RpcContext {
  const base = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "maintenance" }),
    user: { type: "user", id: "u1", accessRules: [] },
  });
  return {
    ...base,
    auth: {
      ...base.auth,
      resolveReadScope: () =>
        Promise.resolve({ kind: "ids" as const, ids: [...granted] }),
      hasAnyTypeGrant: () => Promise.resolve({ hasGrant: granted.size > 0 }),
    },
  };
}

/** A caller holding the global read rule; `hidden` are team-private maintenances. */
function globalContext(hidden: string[] = []): RpcContext {
  const base = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "maintenance" }),
    user: { type: "user", id: "u2", accessRules: ["maintenance.maintenance.read"] },
  });
  return {
    ...base,
    auth: {
      ...base.auth,
      resolveReadScope: () =>
        Promise.resolve({ kind: "all" as const, except: hidden }),
    },
  };
}

describe("maintenance router listMaintenances pagination", () => {
  it("team-grant holder: an exact page of readable rows and the readable total", async () => {
    const { router } = buildRouter();
    // Only every 7th row is readable (29 of 200).
    const granted = new Set(TABLE.filter((_, i) => i % 7 === 0).map((r) => r.id));
    const out = await call(
      router.listMaintenances,
      { limit: 10, offset: 5, includeCompleted: true },
      { context: teamScopedContext(granted) },
    );

    expect(out.total).toBe(granted.size);
    expect(out.limit).toBe(10);
    expect(out.offset).toBe(5);
    // List order is preserved: readable rows 5..14.
    expect(out.items.map((r) => r.id)).toEqual(
      Array.from({ length: 10 }, (_, n) => `m-${(n + 5) * 7}`),
    );
  });

  it("global-rule holder: sees everything except private maintenances without a grant", async () => {
    const { router } = buildRouter();
    const out = await call(
      router.listMaintenances,
      { limit: 100, offset: 0 },
      { context: globalContext(["m-0", "m-1"]) },
    );
    expect(out.total).toBe(198);
    expect(out.items[0]?.id).toBe("m-2");
    expect(out.items.map((r) => r.id)).not.toContain("m-0");
  });

  it("neither a rule nor a grant: a categorical 403 instead of an empty page", async () => {
    const { router } = buildRouter();
    await expect(
      call(
        router.listMaintenances,
        { limit: 10, offset: 0 },
        { context: teamScopedContext(new Set()) },
      ),
    ).rejects.toThrow();
  });

  it("service caller: unrestricted scope", async () => {
    const { router, listMaintenancePage } = buildRouter();
    const base = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "maintenance" }),
    });
    const out = await call(
      router.listMaintenances,
      { limit: 5, offset: 0 },
      {
        context: {
          ...base,
          user: { type: "service", pluginId: "automation" },
        },
      },
    );
    expect(out.total).toBe(200);
    expect(listMaintenancePage.mock.calls[0]?.[0].scope).toEqual({
      kind: "all",
      except: [],
    });
  });

  it("hands the filters, scope and page to the query (nothing is filtered afterwards)", async () => {
    const { router, listMaintenancePage } = buildRouter();
    await call(
      router.listMaintenances,
      { limit: 3, offset: 6, includeCompleted: true, query: "db" },
      { context: teamScopedContext(new Set(["m-1", "m-2"])) },
    );
    expect(listMaintenancePage.mock.calls).toHaveLength(1);
    const args = listMaintenancePage.mock.calls[0]?.[0] as unknown as {
      filters: { includeCompleted?: boolean; query?: string };
      scope: ReadScope;
      limit: number;
      offset: number;
    };
    expect(args.filters).toMatchObject({ includeCompleted: true, query: "db" });
    expect(args.scope).toEqual({ kind: "ids", ids: ["m-1", "m-2"] });
    expect([args.limit, args.offset]).toEqual([3, 6]);
  });

  it("pages through the whole readable set without gaps or repeats", async () => {
    const { router } = buildRouter();
    const granted = new Set(TABLE.filter((_, i) => i % 7 === 0).map((r) => r.id));
    const seen: string[] = [];
    for (let offset = 0; offset < granted.size; offset += 10) {
      const page = await call(
        router.listMaintenances,
        { limit: 10, offset },
        { context: teamScopedContext(granted) },
      );
      expect(page.total).toBe(granted.size);
      seen.push(...page.items.map((r) => r.id));
    }
    expect(seen).toEqual(Array.from({ length: granted.size }, (_, n) => `m-${n * 7}`));
  });

  it("returns an empty page past the end but keeps the total", async () => {
    const { router } = buildRouter();
    const out = await call(
      router.listMaintenances,
      { limit: 10, offset: 90 },
      { context: teamScopedContext(new Set(["m-3", "m-9"])) },
    );
    expect(out).toEqual({ items: [], total: 2, limit: 10, offset: 90 });
  });

  it("applies the default page size when the caller sends none", async () => {
    const { router } = buildRouter();
    const out = await call(router.listMaintenances, undefined, {
      context: teamScopedContext(new Set(TABLE.map((r) => r.id))),
    });
    expect(out.limit).toBe(20);
    expect(out.offset).toBe(0);
    expect(out.items).toHaveLength(20);
    expect(out.total).toBe(200);
  });

  it("rejects a page size above the platform maximum", async () => {
    const { router } = buildRouter();
    await expect(
      call(
        router.listMaintenances,
        { limit: 101 },
        { context: teamScopedContext(new Set(["m-1"])) },
      ),
    ).rejects.toThrow();
  });
});
