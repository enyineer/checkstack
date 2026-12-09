import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { createRouter } from "./router";

/**
 * `listMaintenances` pagination for a TEAM-SCOPED caller. The page and `total` must
 * count only READABLE rows, so the router resolves the ordered ids first,
 * filters them through the platform `listAccess` hook, and loads just the page.
 * These tests drive the REAL router through `call` against an in-memory table
 * that mirrors the service's id-list and by-ids reads.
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
  const listMaintenanceIds = mock(async () => TABLE.map((r) => r.id));
  const listMaintenances = mock(async (filters?: { ids?: string[] }) => {
    const wanted = new Set(filters?.ids);
    // Out of order on purpose: the router must restore the list order.
    return TABLE.filter((r) => wanted.has(r.id)).toReversed();
  });
  const wrapList = mock(
    async (_filters: unknown, loader: () => Promise<string[]>) => loader(),
  );

  const router = createRouter({
    service: {
      listMaintenanceIds,
      listMaintenances,
      // No system links: these tests are about the per-maintenance grants.
      listSystemIdsByMaintenance: async () => new Map(),
    } as unknown as Parameters<
      typeof createRouter
    >[0]["service"],
    signalService: {} as never,
    catalogClient: {} as never,
    notificationClient: {} as never,
    authClient: {} as never,
    logger: createMockRpcContext().logger,
    cache: { wrapList } as unknown as Parameters<
      typeof createRouter
    >[0]["cache"],
    entityHandle: {} as never,
  });
  return { router, listMaintenanceIds, listMaintenances, wrapList };
}

function teamScopedContext(granted: Set<string>): RpcContext {
  const base = createMockRpcContext({
    pluginMetadata: { pluginId: "maintenance" },
    user: { type: "user", id: "u1", accessRules: [] },
  });
  return {
    ...base,
    auth: {
      ...base.auth,
      listAccessibleObjectIds: (p: { objectIds: string[] }) =>
        Promise.resolve(p.objectIds.filter((id) => granted.has(id))),
    },
  };
}

describe("maintenance router listMaintenances pagination", () => {
  it("returns an exact page of readable rows and the readable total", async () => {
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
    expect(out.items.every((r) => granted.has(r.id))).toBe(true);
    // List order is preserved: readable rows 5..14.
    expect(out.items.map((r) => r.id)).toEqual(
      Array.from({ length: 10 }, (_, n) => `m-${(n + 5) * 7}`),
    );
  });

  it("loads only the rows of the requested page", async () => {
    const { router, listMaintenances } = buildRouter();
    await call(
      router.listMaintenances,
      { limit: 3, offset: 0 },
      { context: teamScopedContext(new Set(TABLE.filter((_, i) => i % 7 === 0).map((r) => r.id))) },
    );
    expect(listMaintenances.mock.calls).toHaveLength(1);
    expect((listMaintenances.mock.calls[0]?.[0] as { ids: string[] }).ids).toEqual([
      "m-0",
      "m-7",
      "m-14",
    ]);
  });

  it("loads the page rows without the service's hide-finished default", async () => {
    // The ids are already narrowed by the list filters, so the by-ids read must
    // not re-apply the default that hides finished rows (regression: a page of
    // only finished rows came back empty even with the finished filter on).
    const { router, listMaintenances } = buildRouter();
    await call(
      router.listMaintenances,
      { limit: 3, offset: 0, includeCompleted: true },
      { context: teamScopedContext(new Set(TABLE.map((r) => r.id))) },
    );
    expect(
      (listMaintenances.mock.calls[0]?.[0] as { includeCompleted?: boolean }).includeCompleted,
    ).toBe(true);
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
    const out = await call(
      router.listMaintenances,
      undefined,
      { context: teamScopedContext(new Set(TABLE.map((r) => r.id))) },
    );
    expect(out.limit).toBe(20);
    expect(out.offset).toBe(0);
    expect(out.items).toHaveLength(20);
    expect(out.total).toBe(200);
  });

  it("caches the ordered id list per filter shape, not per page", async () => {
    const { router, wrapList } = buildRouter();
    await call(router.listMaintenances, { limit: 5, offset: 0 }, { context: teamScopedContext(new Set(["m-60"])) });
    await call(router.listMaintenances, { limit: 5, offset: 5 }, { context: teamScopedContext(new Set(["m-60"])) });
    const keys = wrapList.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(key).not.toHaveProperty("limit");
      expect(key).not.toHaveProperty("offset");
    }
  });

  it("bypasses the list cache for a free-text search", async () => {
    const { router, wrapList, listMaintenanceIds } = buildRouter();
    await call(
      router.listMaintenances,
      { query: "db" },
      { context: teamScopedContext(new Set(["m-1"])) },
    );
    expect(wrapList).not.toHaveBeenCalled();
    expect(listMaintenanceIds).toHaveBeenCalledTimes(1);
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
