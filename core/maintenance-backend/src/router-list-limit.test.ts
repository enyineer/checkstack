import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { createRouter } from "./router";

/**
 * `listMaintenances` with a `limit` for a TEAM-SCOPED caller. The SQL LIMIT
 * runs before the `listKey` read post-filter, so without the `listAccess` fill
 * the caller would get only the readable rows inside the first SQL page. These
 * tests drive the REAL router through `call` against an in-memory table that
 * honors `limit` / `offset` the way the service does.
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
  const listMaintenances = mock(
    async (filters?: { limit?: number; offset?: number }) => {
      const offset = filters?.offset ?? 0;
      return filters?.limit === undefined
        ? TABLE
        : TABLE.slice(offset, offset + filters.limit);
    },
  );
  const wrapList = mock(
    async (_filters: unknown, loader: () => Promise<Row[]>) => loader(),
  );

  const router = createRouter({
    service: { listMaintenances } as unknown as Parameters<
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
  return { router, listMaintenances, wrapList };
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

describe("maintenance router listMaintenances limit fill", () => {
  it("returns `limit` readable rows even when they sit beyond the first SQL page", async () => {
    const { router, listMaintenances } = buildRouter();
    // Only every 7th maintenance is readable: the first 20 rows hold just 3.
    const granted = new Set(
      TABLE.filter((_, i) => i % 7 === 0).map((r) => r.id),
    );
    const { maintenances } = await call(
      router.listMaintenances,
      { limit: 20, includeCompleted: true },
      { context: teamScopedContext(granted) },
    );

    expect(maintenances).toHaveLength(20);
    expect(maintenances.every((m) => granted.has(m.id))).toBe(true);
    expect(maintenances.map((m) => m.id)).toEqual(
      Array.from({ length: 20 }, (_, n) => `m-${n * 7}`),
    );
    expect(listMaintenances.mock.calls.length).toBeGreaterThan(1);
  });

  it("routes batches through the list cache with the offset in the key input", async () => {
    const { router, wrapList } = buildRouter();
    await call(
      router.listMaintenances,
      { limit: 5, includeCompleted: true },
      { context: teamScopedContext(new Set(["m-60"])) },
    );
    const keyInputs = wrapList.mock.calls.map(
      (c) => c[0] as { offset: number; limit: number },
    );
    expect(keyInputs.length).toBeGreaterThan(1);
    expect(keyInputs.map((k) => k.offset)).toEqual(
      keyInputs.map((_, n) => n * 50),
    );
  });

  it("returns fewer rows only when fewer readable rows exist", async () => {
    const { router } = buildRouter();
    const { maintenances } = await call(
      router.listMaintenances,
      { limit: 20, includeCompleted: true },
      { context: teamScopedContext(new Set(["m-150", "m-199"])) },
    );
    expect(maintenances.map((m) => m.id)).toEqual(["m-150", "m-199"]);
  });

  it("applies the default limit when the caller sends none (never an unbounded read)", async () => {
    const { router, listMaintenances } = buildRouter();
    const { maintenances } = await call(
      router.listMaintenances,
      { includeCompleted: true },
      { context: teamScopedContext(new Set(["m-3", "m-9"])) },
    );
    // Every service read carries a bounded page size, so a no-limit request
    // cannot scan the whole table in one query.
    expect(listMaintenances.mock.calls.length).toBeGreaterThan(0);
    for (const [arg] of listMaintenances.mock.calls) {
      expect(typeof (arg as { limit?: number }).limit).toBe("number");
    }
    // Post-filter still applies.
    expect(maintenances.map((i) => i.id)).toEqual(["m-3", "m-9"]);
  });
});
