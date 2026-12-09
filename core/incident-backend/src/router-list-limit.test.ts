import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { createRouter } from "./router";

/**
 * `listIncidents` pagination for a TEAM-SCOPED caller. The page and `total` must
 * count only READABLE rows, so the router resolves the ordered ids first,
 * filters them through the platform `listAccess` hook, and loads just the page.
 * These tests drive the REAL router through `call` against an in-memory table
 * that mirrors the service's id-list and by-ids reads.
 */

interface Row {
  id: string;
  number: number;
  reference: string;
  title: string;
  status: string;
  severity: string;
  suppressNotifications: boolean;
  healthOverride: null;
  systemIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

/** 200 incidents, newest first (inc-0 is newest). */
const TABLE: Row[] = Array.from({ length: 200 }, (_, i) => ({
  id: `inc-${i}`,
  number: i + 1,
  reference: `INC-${i + 1}`,
  title: `Incident ${i}`,
  status: "investigating",
  severity: "major",
  suppressNotifications: false,
  healthOverride: null,
  systemIds: ["sys-1"],
  createdAt: new Date(2026, 0, 1, 0, 0, 200 - i),
  updatedAt: new Date(2026, 0, 1),
}));

function buildRouter() {
  const listIncidentIds = mock(async () => TABLE.map((r) => r.id));
  const listIncidents = mock(async (filters?: { ids?: string[] }) => {
    const wanted = new Set(filters?.ids);
    // Out of order on purpose: the router must restore the list order.
    return TABLE.filter((r) => wanted.has(r.id)).toReversed();
  });
  const wrapList = mock(
    async (_filters: unknown, loader: () => Promise<string[]>) => loader(),
  );

  const router = createRouter({
    service: {
      listIncidentIds,
      listIncidents,
      // No system links: these tests are about the per-incident grants.
      listSystemIdsByIncident: async () => new Map(),
    } as unknown as Parameters<
      typeof createRouter
    >[0]["service"],
    signalService: {} as never,
    eventBus: {} as never,
    catalogClient: {} as never,
    notificationClient: {} as never,
    authClient: {} as never,
    logger: createMockRpcContext().logger,
    cache: { wrapList } as unknown as Parameters<
      typeof createRouter
    >[0]["cache"],
  });
  return { router, listIncidentIds, listIncidents, wrapList };
}

function teamScopedContext(granted: Set<string>): RpcContext {
  const base = createMockRpcContext({
    pluginMetadata: { pluginId: "incident" },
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

describe("incident router listIncidents pagination", () => {
  it("returns an exact page of readable rows and the readable total", async () => {
    const { router } = buildRouter();
    // Only every 7th row is readable (29 of 200).
    const granted = new Set(TABLE.filter((_, i) => i % 7 === 0).map((r) => r.id));
    const out = await call(
      router.listIncidents,
      { limit: 10, offset: 5, includeResolved: true },
      { context: teamScopedContext(granted) },
    );

    expect(out.total).toBe(granted.size);
    expect(out.limit).toBe(10);
    expect(out.offset).toBe(5);
    expect(out.items.every((r) => granted.has(r.id))).toBe(true);
    // List order is preserved: readable rows 5..14.
    expect(out.items.map((r) => r.id)).toEqual(
      Array.from({ length: 10 }, (_, n) => `inc-${(n + 5) * 7}`),
    );
  });

  it("loads only the rows of the requested page", async () => {
    const { router, listIncidents } = buildRouter();
    await call(
      router.listIncidents,
      { limit: 3, offset: 0 },
      { context: teamScopedContext(new Set(TABLE.filter((_, i) => i % 7 === 0).map((r) => r.id))) },
    );
    expect(listIncidents.mock.calls).toHaveLength(1);
    expect((listIncidents.mock.calls[0]?.[0] as { ids: string[] }).ids).toEqual([
      "inc-0",
      "inc-7",
      "inc-14",
    ]);
  });

  it("loads the page rows without the service's hide-finished default", async () => {
    // The ids are already narrowed by the list filters, so the by-ids read must
    // not re-apply the default that hides finished rows (regression: a page of
    // only finished rows came back empty even with the finished filter on).
    const { router, listIncidents } = buildRouter();
    await call(
      router.listIncidents,
      { limit: 3, offset: 0, includeResolved: true },
      { context: teamScopedContext(new Set(TABLE.map((r) => r.id))) },
    );
    expect(
      (listIncidents.mock.calls[0]?.[0] as { includeResolved?: boolean }).includeResolved,
    ).toBe(true);
  });

  it("pages through the whole readable set without gaps or repeats", async () => {
    const { router } = buildRouter();
    const granted = new Set(TABLE.filter((_, i) => i % 7 === 0).map((r) => r.id));
    const seen: string[] = [];
    for (let offset = 0; offset < granted.size; offset += 10) {
      const page = await call(
        router.listIncidents,
        { limit: 10, offset },
        { context: teamScopedContext(granted) },
      );
      seen.push(...page.items.map((r) => r.id));
    }
    expect(seen).toEqual(Array.from({ length: granted.size }, (_, n) => `inc-${n * 7}`));
  });

  it("returns an empty page past the end but keeps the total", async () => {
    const { router } = buildRouter();
    const out = await call(
      router.listIncidents,
      { limit: 10, offset: 90 },
      { context: teamScopedContext(new Set(["inc-3", "inc-9"])) },
    );
    expect(out).toEqual({ items: [], total: 2, limit: 10, offset: 90 });
  });

  it("applies the default page size when the caller sends none", async () => {
    const { router } = buildRouter();
    const out = await call(
      router.listIncidents,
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
    await call(router.listIncidents, { limit: 5, offset: 0 }, { context: teamScopedContext(new Set(["inc-60"])) });
    await call(router.listIncidents, { limit: 5, offset: 5 }, { context: teamScopedContext(new Set(["inc-60"])) });
    const keys = wrapList.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(key).not.toHaveProperty("limit");
      expect(key).not.toHaveProperty("offset");
    }
  });

  it("bypasses the list cache for a free-text search", async () => {
    const { router, wrapList, listIncidentIds } = buildRouter();
    await call(
      router.listIncidents,
      { query: "db" },
      { context: teamScopedContext(new Set(["inc-1"])) },
    );
    expect(wrapList).not.toHaveBeenCalled();
    expect(listIncidentIds).toHaveBeenCalledTimes(1);
  });

  it("rejects a page size above the platform maximum", async () => {
    const { router } = buildRouter();
    await expect(
      call(
        router.listIncidents,
        { limit: 101 },
        { context: teamScopedContext(new Set(["inc-1"])) },
      ),
    ).rejects.toThrow();
  });
});
