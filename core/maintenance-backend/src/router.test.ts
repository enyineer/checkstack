import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createRouter } from "./router";
import {
  maintenanceAlertType,
  maintenanceTarget,
  type MaintenanceStatus,
} from "@checkstack/maintenance-common";
import { catalogSystemTarget } from "@checkstack/catalog-common";

/**
 * Bulk-action authorization + per-id partial-success tests for the maintenance
 * router. These drive the REAL `bulkDeleteMaintenances` / `bulkCloseMaintenances`
 * procedures through `call`, so the platform `bulk` middleware runs and
 * pre-partitions `input.ids` before the handler. The "resolve"-equivalent for a
 * maintenance is CLOSE (status -> completed), so mass-resolve == bulk close.
 *
 * We assert only authorized ids are ever passed to the service (RLAC
 * never-fail-open), denied ids are reported `forbidden`, missing ids
 * `notFound`, and a per-id service throw is isolated as `error`.
 */

interface FakeMaintenance {
  id: string;
  title: string;
  description?: string;
  status: string;
  suppressNotifications: boolean;
  startAt: Date;
  endAt: Date;
  systemIds: string[];
  createdAt: Date;
  updatedAt: Date;
  updates: unknown[];
  links: unknown[];
}

function makeMaintenance(id: string, status = "scheduled"): FakeMaintenance {
  return {
    id,
    title: `Maintenance ${id}`,
    status,
    suppressNotifications: false,
    startAt: new Date("2026-01-01T00:00:00Z"),
    endAt: new Date("2026-01-01T01:00:00Z"),
    systemIds: ["sys-1"],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    updates: [],
    links: [],
  };
}

const PRESENT = new Set(["m-ok", "m-throw"]);

function buildRouter({
  storedStatus = "scheduled",
  readsAs = "scheduled",
  privateIds = async () => [],
}: {
  /** The status the database holds. */
  storedStatus?: MaintenanceStatus;
  /** The status a read reports, which follows the clock. */
  readsAs?: MaintenanceStatus;
  privateIds?: () => Promise<string[]>;
} = {}) {
  const deleteMaintenance = mock(async (id: string) => {
    if (id === "m-throw") throw new Error("db exploded");
    return PRESENT.has(id);
  });
  const closeMaintenance = mock(async (id: string): Promise<
    { maintenance: FakeMaintenance; outcome: "closed" | "cancelled" } | undefined
  > => {
    if (id === "m-throw") throw new Error("db exploded");
    return PRESENT.has(id)
      ? {
          maintenance: makeMaintenance(id, "completed"),
          outcome: "closed" as const,
        }
      : undefined;
  });
  const getMaintenance = mock(async (id: string) =>
    PRESENT.has(id) ? makeMaintenance(id, readsAs) : undefined,
  );
  const addUpdate = mock(
    async (input: { maintenanceId: string; message: string }) => ({
      id: "upd-1",
      maintenanceId: input.maintenanceId,
      message: input.message,
      visibility: "public",
      createdAt: new Date("2026-01-01T00:00:00Z"),
      editedAt: null,
    }),
  );

  // Existence only - the READ scope comes from the platform middleware,
  // which is what the resolveMaintenanceRefs tests below prove.
  const findExistingMaintenanceIds = mock(async (ids: string[]) =>
    ids.filter((id) => PRESENT.has(id)),
  );

  const getBulkMaintenanceUpdates = mock(async (_ids: string[]): Promise<Record<string, unknown[]>> => ({}));
  const getUserById = mock(async (_input: { userId: string }): Promise<{ name: string } | undefined> => undefined);

  const service = {
    getMaintenance,
    getBulkMaintenanceUpdates,
    deleteMaintenance,
    closeMaintenance,
    addUpdate,
    findExistingMaintenanceIds,
    getManyEntityStates: async (ids: string[]) =>
      Object.fromEntries(ids.map((id) => [id, { status: storedStatus }])),
    listSystemIdsByMaintenance: async () => new Map<string, string[]>(),
  } as unknown as Parameters<typeof createRouter>[0]["service"];

  // Fake entity handle: run apply directly (mirrors withEntityWrite's no-handle
  // fallback) so the plugin write still executes without the real framework.
  const entityHandle = {
    mutate: async ({ apply }: { apply: () => Promise<unknown> }) => {
      await apply();
    },
    remove: async ({ apply }: { apply: () => Promise<unknown> }) => {
      await apply();
    },
  } as unknown as Parameters<typeof createRouter>[0]["entityHandle"];

  const broadcast = mock(async () => {});
  const invalidateForMutation = mock(async () => {});
  const notifyFollowers = mock(async () => {});
  const removeNotificationResource = mock(async () => ({ removedFollows: 0 }));

  const router = createRouter({
    service,
    signalService: { broadcast } as unknown as Parameters<
      typeof createRouter
    >[0]["signalService"],
    catalogClient: {
      getSystem: mock(async () => undefined),
    } as unknown as Parameters<typeof createRouter>[0]["catalogClient"],
    notificationClient: {
      notifyFollowers,
      removeNotificationResource,
    } as unknown as Parameters<typeof createRouter>[0]["notificationClient"],
    authClient: {
      getUserById,
      listPrivateObjectIds: privateIds,
    } as unknown as Parameters<typeof createRouter>[0]["authClient"],
    logger: createMockRpcContext().logger,
    cache: {
      invalidateForMutation,
      wrapMaintenance: (_id: string, load: () => Promise<unknown>) => load(),
    } as unknown as Parameters<
      typeof createRouter
    >[0]["cache"],
    entityHandle,
  });

  return {
    router,
    getMaintenance,
    getBulkMaintenanceUpdates,
    getUserById,
    deleteMaintenance,
    closeMaintenance,
    addUpdate,
    findExistingMaintenanceIds,
    notifyFollowers,
    removeNotificationResource,
  };
}

function teamScopedContext(granted: string[]): RpcContext {
  const base = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "maintenance" }),
    user: { type: "user", id: "u1", accessRules: [] },
  });
  return {
    ...base,
    auth: {
      ...base.auth,
      listAccessibleObjectIds: (p: { objectIds: string[] }) =>
        Promise.resolve(p.objectIds.filter((id) => granted.includes(id))),
      resolveReadScope: () =>
        Promise.resolve({ kind: "ids" as const, ids: granted }),
    },
  };
}

describe("maintenance router bulkDeleteMaintenances", () => {
  it("deletes only authorized ids and reports forbidden/notFound/error per id", async () => {
    const { router, deleteMaintenance } = buildRouter();
    const ctx = teamScopedContext(["m-ok", "m-missing", "m-throw"]);

    const { results } = await call(
      router.bulkDeleteMaintenances,
      { ids: ["m-ok", "m-missing", "m-throw", "m-forbidden"] },
      { context: ctx },
    );

    const byId = Object.fromEntries(results.map((r) => [r.id, r.status]));
    expect(byId["m-ok"]).toBe("deleted");
    expect(byId["m-missing"]).toBe("notFound");
    expect(byId["m-throw"]).toBe("error");
    expect(byId["m-forbidden"]).toBe("forbidden");

    const deletedIds = deleteMaintenance.mock.calls.map((c) => c[0]);
    expect(deletedIds).not.toContain("m-forbidden");
    expect(deletedIds).toContain("m-ok");
  });

  it("removes the follows of each deleted maintenance, and only those", async () => {
    const { router, removeNotificationResource } = buildRouter();
    const ctx = teamScopedContext(["m-ok", "m-missing", "m-throw"]);

    await call(
      router.bulkDeleteMaintenances,
      { ids: ["m-ok", "m-missing", "m-throw", "m-forbidden"] },
      { context: ctx },
    );

    expect(removeNotificationResource).toHaveBeenCalledTimes(1);
    expect(removeNotificationResource).toHaveBeenCalledWith({
      targetTypeId: maintenanceTarget.id,
      resourceKey: "m-ok",
    });
  });
});

describe("maintenance router bulkCloseMaintenances (mass resolve == complete)", () => {
  it("closes only authorized ids and reports forbidden/notFound/error per id", async () => {
    const { router, closeMaintenance } = buildRouter();
    const ctx = teamScopedContext(["m-ok", "m-missing", "m-throw"]);

    const { results } = await call(
      router.bulkCloseMaintenances,
      {
        ids: ["m-ok", "m-missing", "m-throw", "m-forbidden"],
        message: "batch complete",
      },
      { context: ctx },
    );

    const byId = Object.fromEntries(results.map((r) => [r.id, r.status]));
    expect(byId["m-ok"]).toBe("completed");
    expect(byId["m-missing"]).toBe("notFound");
    expect(byId["m-throw"]).toBe("error");
    expect(byId["m-forbidden"]).toBe("forbidden");

    const closedIds = closeMaintenance.mock.calls.map((c) => c[0]);
    expect(closedIds).not.toContain("m-forbidden");
    expect(closedIds).toContain("m-ok");
  });
});

describe("maintenance router addUpdate notification", () => {
  it("notifies followers of the maintenance with its affected systems as parents", async () => {
    const { router, notifyFollowers } = buildRouter();
    const ctx = teamScopedContext(["m-ok"]);

    await call(
      router.addUpdate,
      { maintenanceId: "m-ok", message: "Started", visibility: "public" },
      { context: ctx },
    );

    const payload = (
      notifyFollowers.mock.calls[0] as unknown[] | undefined
    )?.[0] as { alertTypeId?: string; about?: unknown } | undefined;
    expect(payload?.alertTypeId).toBe(maintenanceAlertType.id);
    expect(payload?.about).toEqual([
      {
        targetTypeId: maintenanceTarget.id,
        resourceKey: "m-ok",
        parents: [
          { targetTypeId: catalogSystemTarget.id, resourceKey: "sys-1" },
        ],
      },
    ]);
  });

  it("carries the latest update text into the follower notification body", async () => {
    const { router, notifyFollowers } = buildRouter();
    const ctx = teamScopedContext(["m-ok"]);

    await call(
      router.addUpdate,
      {
        maintenanceId: "m-ok",
        message: "Patch applied, verifying replicas",
        visibility: "public",
      },
      { context: ctx },
    );

    // A message-only (no status change) PUBLIC update still notifies, mirroring
    // the incident router, so the latest update text reaches followers.
    expect(notifyFollowers).toHaveBeenCalledTimes(1);
    const payload = (
      notifyFollowers.mock.calls[0] as unknown[] | undefined
    )?.[0] as { body?: string } | undefined;
    expect(payload?.body).toContain("has been updated");
    expect(payload?.body).toContain("\n\nPatch applied, verifying replicas");
  });

  it("carries the update text as markdown, unescaped (the reported bug)", async () => {
    const { router, notifyFollowers } = buildRouter();
    const ctx = teamScopedContext(["m-ok"]);

    await call(
      router.addUpdate,
      {
        maintenanceId: "m-ok",
        message: "See [the page](https://example.com/x) **now**",
        visibility: "public",
      },
      { context: ctx },
    );

    const payload = (
      notifyFollowers.mock.calls[0] as unknown[] | undefined
    )?.[0] as { body?: string } | undefined;
    // The markdown reaches the body intact so downstream renderers turn it into
    // a real link/emphasis - it is no longer escaped to raw text. Active-content
    // safety is the renderer's job (markdownToHtml's allow-list), covered by
    // core/backend-api/src/markdown.test.ts, not by escaping the body here.
    expect(payload?.body).toContain("[the page](https://example.com/x)");
    expect(payload?.body).toContain("**now**");
    expect(payload?.body).not.toContain("\\[the page\\]");
  });

  const toldAfter = async ({
    input,
    ...setup
  }: Parameters<typeof buildRouter>[0] & {
    input: { statusChange?: MaintenanceStatus; visibility?: "public" | "logged_in" };
  }) => {
    const { router, notifyFollowers } = buildRouter(setup);
    await call(
      router.addUpdate,
      { maintenanceId: "m-ok", message: "customer X moves first", ...input },
      { context: teamScopedContext(["m-ok"]) },
    );
    return (notifyFollowers.mock.calls[0] as unknown[] | undefined)?.[0] as {
      title: string;
      body: string;
      externalBody?: string | null;
      thread: { event: string };
    };
  };

  it("says started and completed when the job posts them, though the clock already says so", async () => {
    const started = await toldAfter({
      storedStatus: "scheduled",
      readsAs: "in_progress",
      input: { statusChange: "in_progress" },
    });
    expect(started.title).toStartWith("Maintenance started");
    const completed = await toldAfter({
      storedStatus: "in_progress",
      readsAs: "completed",
      input: { statusChange: "completed" },
    });
    expect(completed.title).toStartWith("Maintenance completed");
    expect(completed.thread.event).toBe("resolve");
    const again = await toldAfter({
      storedStatus: "completed",
      input: { statusChange: "completed" },
    });
    expect(again.title).toStartWith("Maintenance updated");
  });

  it("keeps the text of a signed-in-only update from readers without an account", async () => {
    const note = await toldAfter({ input: { visibility: "logged_in" } });
    expect(note.body).toContain("customer X moves first");
    expect(note.externalBody).toBeNull();

    const withStatus = await toldAfter({
      input: { visibility: "logged_in", statusChange: "in_progress" },
    });
    expect(withStatus.externalBody).toContain("has been started");
    expect(withStatus.externalBody).not.toContain("customer X");

    const open = await toldAfter({ input: { visibility: "public" } });
    expect(open.externalBody).toBe(open.body);
  });

  it("tells readers without an account nothing about a private window, or when privacy is unknown", async () => {
    const hidden = await toldAfter({ input: {}, privateIds: async () => ["m-ok"] });
    expect(hidden.body).toContain("customer X moves first");
    expect(hidden.externalBody).toBeNull();
    const unknown = await toldAfter({
      input: {},
      privateIds: async () => {
        throw new Error("auth is down");
      },
    });
    expect(unknown.externalBody).toBeNull();
  });

  it("does NOT notify followers (and never leaks text) for an internal-only update", async () => {
    const { router, notifyFollowers } = buildRouter();
    const ctx = teamScopedContext(["m-ok"]);

    await call(
      router.addUpdate,
      {
        maintenanceId: "m-ok",
        message: "operator note: rolling back on the quiet",
        visibility: "internal",
      },
      { context: ctx },
    );

    // An internal operator note must never reach followers.
    expect(notifyFollowers).not.toHaveBeenCalled();
  });
});

/**
 * `resolveMaintenanceRefs` backs viewability-aware mention rendering. Driven
 * through `call` so the contract's `listFilter` read scope is resolved -
 * that middleware scope, not the handler, is what turns "exists" into "and you
 * may read it". Mirrors the incident-backend suite.
 */
describe("maintenance router resolveMaintenanceRefs", () => {
  it("returns only ids the team-scoped caller may READ", async () => {
    const { router } = buildRouter();
    const ctx = teamScopedContext(["m-ok"]);

    const { maintenances } = await call(
      router.resolveMaintenanceRefs,
      { ids: ["m-ok", "m-throw"] },
      { context: ctx },
    );

    expect(maintenances).toEqual([{ id: "m-ok" }]);
  });

  it("omits an id that does not exist, even when granted", async () => {
    const { router } = buildRouter();
    const ctx = teamScopedContext(["m-ok", "m-missing"]);

    const { maintenances } = await call(
      router.resolveMaintenanceRefs,
      { ids: ["m-ok", "m-missing"] },
      { context: ctx },
    );

    expect(maintenances).toEqual([{ id: "m-ok" }]);
  });

  it("makes an unreadable maintenance indistinguishable from a missing one", async () => {
    const { router } = buildRouter();
    const ctx = teamScopedContext([]);

    const { maintenances } = await call(
      router.resolveMaintenanceRefs,
      { ids: ["m-ok", "m-missing"] },
      { context: ctx },
    );

    expect(maintenances).toEqual([]);
  });

  it("discloses nothing beyond the id", async () => {
    const { router } = buildRouter();
    const ctx = teamScopedContext(["m-ok"]);

    const { maintenances } = await call(
      router.resolveMaintenanceRefs,
      { ids: ["m-ok"] },
      { context: ctx },
    );

    expect(Object.keys(maintenances[0] ?? {})).toEqual(["id"]);
  });

  it("accepts an empty id list without querying", async () => {
    const { router, findExistingMaintenanceIds } = buildRouter();
    const ctx = teamScopedContext(["m-ok"]);

    const { maintenances } = await call(
      router.resolveMaintenanceRefs,
      { ids: [] },
      { context: ctx },
    );

    expect(maintenances).toEqual([]);
    expect(findExistingMaintenanceIds).toHaveBeenCalledWith([]);
  });

  it("rejects an id list beyond the contract's bound", async () => {
    const { router } = buildRouter();
    const ctx = teamScopedContext(["m-ok"]);

    await expect(
      call(
        router.resolveMaintenanceRefs,
        { ids: Array.from({ length: 201 }, (_, i) => `m-${i}`) },
        { context: ctx },
      ),
    ).rejects.toThrow();
  });
});

describe("maintenance router: who wrote an update", () => {
  const update = (id: string, createdBy: string) => ({
    id,
    maintenanceId: "m-ok",
    message: id,
    visibility: "public" as const,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    createdBy,
  });
  const updates = [update("own", "u1"), update("other", "u2")];
  const callerWith = (rules: string[]): RpcContext => {
    const base = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "maintenance" }),
      user: { type: "user", id: "u1", accessRules: ["maintenance.maintenance.read", ...rules] },
    });
    return {
      ...base,
      auth: {
        ...base.auth,
        check: async ({ hasGlobalAccess }: { hasGlobalAccess: boolean }) => ({
          hasAccess: hasGlobalAccess,
        }),
        listAccessibleObjectIds: async ({ objectIds }: { objectIds: string[] }) => objectIds,
      },
    };
  };
  const routerWithUpdates = () => {
    const built = buildRouter();
    built.getMaintenance.mockImplementation(
      async (id: string) => ({ ...makeMaintenance(id), updates }) as never,
    );
    built.getBulkMaintenanceUpdates.mockImplementation(async () => ({ "m-ok": updates }));
    built.getUserById.mockImplementation(async ({ userId }) => ({ name: `Name of ${userId}` }));
    return built;
  };

  it("is not told to a reader, except for their own updates", async () => {
    const { router, getUserById } = routerWithUpdates();
    const context = callerWith([]);
    const single = await call(router.getMaintenance, { id: "m-ok" }, { context });
    const bulk = await call(router.getBulkMaintenanceUpdates, { maintenanceIds: ["m-ok"] }, { context });
    for (const list of [single?.updates, bulk.updates["m-ok"]]) {
      expect(list?.map((u) => [u.id, u.createdBy, u.createdByName])).toEqual([
        ["own", "u1", "Name of u1"],
        ["other", undefined, undefined],
      ]);
    }
    expect(getUserById).not.toHaveBeenCalledWith({ userId: "u2" });
  });

  it("is told to a manager", async () => {
    const { router } = routerWithUpdates();
    const single = await call(
      router.getMaintenance,
      { id: "m-ok" },
      { context: callerWith(["maintenance.maintenance.manage"]) },
    );
    expect(single?.updates.map((u) => u.createdByName)).toEqual(["Name of u1", "Name of u2"]);
  });
});

describe("maintenance router closing a finished window", () => {
  const canceled = () => ({
    maintenance: makeMaintenance("m-ok", "cancelled"),
    outcome: "cancelled" as const,
  });

  it("refuses a canceled one and tells nobody", async () => {
    const { router, closeMaintenance, notifyFollowers } = buildRouter();
    closeMaintenance.mockImplementation(async () => canceled());
    const context = teamScopedContext(["m-ok"]);
    await expect(
      call(router.closeMaintenance, { id: "m-ok" }, { context }),
    ).rejects.toThrow("canceled");
    const { results } = await call(
      router.bulkCloseMaintenances,
      { ids: ["m-ok"] },
      { context },
    );
    expect(results).toEqual([{ id: "m-ok", status: "cancelled" }]);
    expect(notifyFollowers).not.toHaveBeenCalled();
  });
});
