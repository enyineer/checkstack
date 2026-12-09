import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { createRouter } from "./router";

/**
 * `listIncidents` with a `limit` for a TEAM-SCOPED caller. The SQL LIMIT runs
 * before the `listKey` read post-filter, so without the `listAccess` fill the
 * caller would get only the readable rows inside the first SQL page. These
 * tests drive the REAL router through `call` against an in-memory incident
 * table that honors `limit` / `offset` the way the service does.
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
  const listIncidents = mock(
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
    service: { listIncidents } as unknown as Parameters<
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
  return { router, listIncidents, wrapList };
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

describe("incident router listIncidents limit fill", () => {
  it("returns `limit` readable rows even when they sit beyond the first SQL page", async () => {
    const { router, listIncidents } = buildRouter();
    // Only every 7th incident is readable: the first 20 rows hold just 3.
    const granted = new Set(
      TABLE.filter((_, i) => i % 7 === 0).map((r) => r.id),
    );
    const { incidents } = await call(
      router.listIncidents,
      { limit: 20, includeResolved: true },
      { context: teamScopedContext(granted) },
    );

    expect(incidents).toHaveLength(20);
    expect(incidents.every((i) => granted.has(i.id))).toBe(true);
    // Newest-first order is preserved.
    expect(incidents.map((i) => i.id)).toEqual(
      Array.from({ length: 20 }, (_, n) => `inc-${n * 7}`),
    );
    expect(listIncidents.mock.calls.length).toBeGreaterThan(1);
  });

  it("routes batches through the list cache with the offset in the key input", async () => {
    const { router, wrapList } = buildRouter();
    await call(
      router.listIncidents,
      { limit: 5, includeResolved: true },
      { context: teamScopedContext(new Set(["inc-60"])) },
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
    const { incidents } = await call(
      router.listIncidents,
      { limit: 20, includeResolved: true },
      { context: teamScopedContext(new Set(["inc-150", "inc-199"])) },
    );
    expect(incidents.map((i) => i.id)).toEqual(["inc-150", "inc-199"]);
  });

  it("applies the default limit when the caller sends none (never an unbounded read)", async () => {
    const { router, listIncidents } = buildRouter();
    const { incidents } = await call(
      router.listIncidents,
      { includeResolved: true },
      { context: teamScopedContext(new Set(["inc-3", "inc-9"])) },
    );
    // Every service read carries a bounded page size, so a no-limit request
    // cannot scan the whole table in one query.
    expect(listIncidents.mock.calls.length).toBeGreaterThan(0);
    for (const [arg] of listIncidents.mock.calls) {
      expect(typeof (arg as { limit?: number }).limit).toBe("number");
    }
    // Post-filter still applies.
    expect(incidents.map((i) => i.id)).toEqual(["inc-3", "inc-9"]);
  });
});
