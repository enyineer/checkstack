import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { coreHooks } from "@checkstack/backend-api";
import { dashboardsResourceTypes } from "@checkstack/dashboards-common";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createRouter } from "./router";
import type { DashboardService } from "./service";

const admin = {
  type: "user" as const,
  id: "admin",
  accessRules: ["*"],
  roles: ["admin"],
};

const dashboardRow = {
  id: "d1",
  systemId: null,
  title: "T",
  description: null,
  tags: [] as string[],
  panels: [],
  visibility: "authenticated" as const,
  visibleRoleIds: [] as string[],
  settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 0 },
  createdBy: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

function scenario({ service: overrides = {} }: { service?: Record<string, unknown> } = {}) {
  /** The tx currently open, and how each transaction ended. */
  let activeTx: { name: string } | undefined;
  const outcomes: ("committed" | "rolled-back")[] = [];
  const writeTx: unknown[] = [];
  const writes: Record<string, unknown> = {};
  for (const [op, fn] of Object.entries({
    create: mock(async () => dashboardRow),
    update: mock(async () => dashboardRow),
    delete: mock(async () => true),
    ...overrides,
  })) {
    writes[op] = async (...args: unknown[]) => {
      writeTx.push(activeTx);
      return (fn as (...a: unknown[]) => Promise<unknown>)(...args);
    };
  }
  const service = {
    ...writes,
    inTransaction: async ({
      run,
    }: {
      run: (a: { tx: unknown; store: unknown }) => Promise<unknown>;
    }) => {
      const tx = { name: `tx${outcomes.length + 1}` };
      activeTx = tx;
      try {
        const result = await run({ tx, store: service });
        outcomes.push("committed");
        return result;
      } catch (error) {
        outcomes.push("rolled-back");
        throw error;
      } finally {
        activeTx = undefined;
      }
    },
  } as unknown as DashboardService;
  const emitHook = mock(() => Promise.resolve());
  const context = createMockRpcContext({ user: admin, emitHook });
  return { router: createRouter({ service }), context, emitHook, outcomes, writeTx };
}

const createInput = {
  title: "T",
  tags: [],
  panels: [],
  visibility: "authenticated" as const,
  visibleRoleIds: [],
  settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 0 },
};

describe("dashboards: core.resource lifecycle hooks", () => {
  it("emits created with the new dashboard id", async () => {
    const { router, context, emitHook } = scenario();
    await call(router.createDashboard, createInput as never, { context });
    expect(emitHook).toHaveBeenCalledTimes(1);
    expect(emitHook).toHaveBeenCalledWith({
      hook: coreHooks.resourceCreated,
      payload: { resourceType: dashboardsResourceTypes.dashboard, ids: ["d1"] },
      tx: expect.anything(),
    });
  });

  it("emits updated with the fields that were set", async () => {
    const { router, context, emitHook } = scenario();
    await call(router.updateDashboard, { id: "d1", title: "New", tags: ["a"] } as never, {
      context,
    });
    expect(emitHook).toHaveBeenCalledWith({
      hook: coreHooks.resourceUpdated,
      payload: {
        resourceType: dashboardsResourceTypes.dashboard,
        ids: ["d1"],
        changedFields: ["title", "tags"],
      },
      tx: expect.anything(),
    });
  });

  it("emits deleted for the removed dashboard", async () => {
    const { router, context, emitHook } = scenario();
    await call(router.deleteDashboard, { id: "d1" }, { context });
    expect(emitHook).toHaveBeenCalledWith({
      hook: coreHooks.resourceDeleted,
      payload: { resourceType: dashboardsResourceTypes.dashboard, ids: ["d1"] },
      tx: expect.anything(),
    });
  });

  it("records every event through the SAME transaction the write ran in", async () => {
    const { router, context, emitHook, writeTx, outcomes } = scenario();
    await call(router.createDashboard, createInput as never, { context });
    await call(router.updateDashboard, { id: "d1", title: "New" } as never, { context });
    await call(router.deleteDashboard, { id: "d1" }, { context });
    const emittedTx = emitHook.mock.calls.map(
      (args) => (args as unknown as [{ tx: unknown }])[0].tx,
    );
    expect(emittedTx).toHaveLength(3);
    expect(writeTx).toHaveLength(3);
    for (const [index, tx] of emittedTx.entries()) {
      expect(tx).toBeDefined();
      expect(tx).toBe(writeTx[index]);
    }
    expect(outcomes).toEqual(["committed", "committed", "committed"]);
  });

  it("a failing emission rolls the write's transaction back and surfaces", async () => {
    const { router, outcomes } = scenario();
    const failing = mock(() => Promise.reject(new Error("outbox insert failed")));
    const context = createMockRpcContext({ user: admin, emitHook: failing });
    await expect(
      call(router.createDashboard, createInput as never, { context }),
    ).rejects.toThrow("outbox insert failed");
    expect(outcomes).toEqual(["rolled-back"]);
  });

  it("emits nothing for a missing dashboard or a failed write", async () => {
    const { router, context, emitHook } = scenario({
      service: {
        create: mock(async () => {
          throw new Error("db down");
        }),
        update: mock(async () => undefined),
        delete: mock(async () => false),
      },
    });
    await expect(
      call(router.createDashboard, createInput as never, { context }),
    ).rejects.toThrow();
    await expect(
      call(router.updateDashboard, { id: "x", title: "a" } as never, { context }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      call(router.deleteDashboard, { id: "x" }, { context }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(emitHook).not.toHaveBeenCalled();
  });
});
