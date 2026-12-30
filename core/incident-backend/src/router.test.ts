import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect, mock } from "bun:test";
import { call } from "@orpc/server";
import { type RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { createRouter } from "./router";
import {
  incidentAlertType,
  incidentHooks,
  incidentResourceTypes,
  incidentTarget,
} from "@checkstack/incident-common";
import { catalogSystemTarget } from "@checkstack/catalog-common";

/**
 * Bulk-action authorization + per-id partial-success tests for the incident
 * router. These drive the REAL `bulkDeleteIncidents` / `bulkResolveIncidents`
 * procedures through `call`, so the platform `bulk` middleware runs and
 * pre-partitions `input.ids` into the caller's authorized subset BEFORE the
 * handler. We assert:
 *   - only authorized ids are ever passed to the service (denied ids are never
 *     acted on — RLAC never-fail-open),
 *   - denied ids are reported `forbidden`, missing ids `notFound`, and a per-id
 *     service throw is isolated as `error` without aborting the batch.
 *
 * The caller is TEAM-SCOPED (no global rule); `listAccessibleObjectIds` returns
 * the granted subset, exactly as the auth backend would.
 */

interface FakeIncident {
  id: string;
  number: number;
  reference: string;
  title: string;
  description?: string;
  status: string;
  severity: string;
  suppressNotifications: boolean;
  healthOverride: string | null;
  systemIds: string[];
  createdAt: Date;
  updatedAt: Date;
  updates: unknown[];
  links: unknown[];
}

function makeIncident(id: string, status = "investigating"): FakeIncident {
  return {
    id,
    number: 1,
    reference: "INC-1",
    title: `Incident ${id}`,
    status,
    severity: "major",
    suppressNotifications: false,
    healthOverride: null,
    systemIds: ["sys-1"],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    updates: [],
    links: [],
  };
}

/** The transaction handle the fake service hands its `inTransaction` hook. */
const TX = { execute: async () => {} };

type WriteOptions = {
  inTransaction?: (args: { tx: typeof TX; incident: FakeIncident }) => Promise<void>;
};

/** Like the real service: the hook runs last, on the write's own tx. */
const recordInTransaction = async (
  options: WriteOptions | undefined,
  incident: FakeIncident,
) => options?.inTransaction?.({ tx: TX, incident });

// Ids that resolve to a real incident. "inc-missing" is absent; "inc-throw"
// exists but its mutate throws.
const PRESENT = new Set(["inc-ok", "inc-throw"]);

function buildRouter() {
  const deleteIncident = mock(async (id: string, options?: WriteOptions) => {
    if (id === "inc-throw") throw new Error("db exploded");
    if (PRESENT.has(id)) await recordInTransaction(options, makeIncident(id));
    return PRESENT.has(id);
  });
  const resolveIncident = mock(
    async (id: string, _message?: string, _userId?: string, options?: WriteOptions) => {
      if (id === "inc-throw") throw new Error("db exploded");
      if (!PRESENT.has(id)) return undefined;
      const resolved = makeIncident(id, "resolved");
      await recordInTransaction(options, resolved);
      return { incident: resolved, resolved: true };
    },
  );
  const statusOverride = new Map<string, string>();
  const getIncident = mock(async (id: string) =>
    PRESENT.has(id)
      ? { ...makeIncident(id), status: statusOverride.get(id) ?? "investigating" }
      : undefined,
  );
  // Echoes the patch back onto the incident, so the lifecycle diff sees what
  // the edit changed.
  const updateIncident = mock(
    async (
      input: { id: string; severity?: string; healthOverride?: string | null },
      options?: WriteOptions,
    ) => {
      if (!PRESENT.has(input.id)) return undefined;
      const updated = {
        ...makeIncident(input.id),
        ...(input.severity === undefined ? {} : { severity: input.severity }),
        ...(input.healthOverride === undefined
          ? {}
          : { healthOverride: input.healthOverride }),
      };
      await recordInTransaction(options, updated);
      return updated;
    },
  );

  const getBulkIncidentUpdates = mock(async (_ids: string[]): Promise<Record<string, unknown[]>> => ({}));

  // Existence only - the READ scope comes from the platform middleware, which
  // is exactly what the resolveIncidentRefs tests below prove.
  const findExistingIncidentIds = mock(async (ids: string[]) =>
    ids.filter((id) => PRESENT.has(id)),
  );

  // INC-1 -> inc-ok, INC-2 -> inc-throw; any other number is unknown.
  const findIncidentIdByNumber = mock(async (n: number) =>
    n === 1 ? "inc-ok" : n === 2 ? "inc-throw" : undefined,
  );

  // The timeline and link writes: the stubs answer for a present incident.
  const addUpdate = mock(
    async (
      input: { incidentId: string; statusChange?: string },
      _userId?: string,
      options?: WriteOptions,
    ) => {
    if (!PRESENT.has(input.incidentId)) throw new Error("FK violation");
    // The post-write read sees the status the update set.
    if (input.statusChange) statusOverride.set(input.incidentId, input.statusChange);
    await recordInTransaction(options, {
      ...makeIncident(input.incidentId),
      status: statusOverride.get(input.incidentId) ?? "investigating",
    });
    return {
      id: "upd-1",
      incidentId: input.incidentId,
      message: "update",
      visibility: "public" as const,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    };
    },
  );
  const deleteUpdate = mock(
    async (_id: string, incidentId: string, options?: WriteOptions) => {
      await recordInTransaction(options, makeIncident(incidentId));
      return incidentId;
    },
  );
  const addLink = mock(async (input: { incidentId: string }, options?: WriteOptions) => {
    await recordInTransaction(options, makeIncident(input.incidentId));
    return {
      id: "link-1",
      incidentId: input.incidentId,
      label: null,
      url: "https://example.com/runbook",
      visibility: "public" as const,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    };
  });
  const removeLink = mock(
    async (_id: string, incidentId: string, options?: WriteOptions) => {
      await recordInTransaction(options, makeIncident(incidentId));
      return incidentId;
    },
  );
  const createIncident = mock(
    async (_input: unknown, _userId: unknown, id: string, options?: WriteOptions) => {
      const created = makeIncident(id);
      await recordInTransaction(options, created);
      return created;
    },
  );

  const service = {
    addUpdate,
    deleteUpdate,
    addLink,
    removeLink,
    createIncident,
    getIncident,
    getBulkIncidentUpdates,
    findIncidentIdByNumber,
    deleteIncident,
    resolveIncident,
    updateIncident,
    findExistingIncidentIds,
    listSystemIdsByIncident: async () => new Map<string, string[]>(),
  } as unknown as Parameters<typeof createRouter>[0]["service"];

  const invalidateForMutation = mock(async () => {});
  const broadcast = mock(async () => {});
  const emit = mock(async () => {});
  const notifyFollowers = mock(async () => {});
  const removeNotificationResource = mock(async () => ({ removedFollows: 0 }));
  const upsertNotificationResource = mock(async () => ({ success: true }));
  const getSystem = mock(async () => undefined);
  const getUserById = mock(async (_input: { userId: string }): Promise<{ name: string } | undefined> => undefined);

  // Cast test doubles: the router only touches these members on the bulk paths.
  const router = createRouter({
    service,
    signalService: { broadcast } as unknown as Parameters<
      typeof createRouter
    >[0]["signalService"],
    eventBus: { emit } as unknown as Parameters<
      typeof createRouter
    >[0]["eventBus"],
    catalogClient: { getSystem } as unknown as Parameters<
      typeof createRouter
    >[0]["catalogClient"],
    notificationClient: {
      notifyFollowers,
      removeNotificationResource,
      upsertNotificationResource,
    } as unknown as Parameters<
      typeof createRouter
    >[0]["notificationClient"],
    authClient: { getUserById, listPrivateObjectIds: async () => [] } as unknown as Parameters<
      typeof createRouter
    >[0]["authClient"],
    logger: createMockRpcContext().logger,
    cache: {
      invalidateForMutation,
      wrapIncident: (_id: string, load: () => Promise<unknown>) => load(),
    } as unknown as Parameters<
      typeof createRouter
    >[0]["cache"],
  });

  return {
    router,
    getUserById,
    getBulkIncidentUpdates,
    getIncident,
    findIncidentIdByNumber,
    deleteIncident,
    resolveIncident,
    updateIncident,
    findExistingIncidentIds,
    addUpdate,
    createIncident,
    emit,
    invalidateForMutation,
    notifyFollowers,
    removeNotificationResource,
    upsertNotificationResource,
  };
}

/** Team-scoped context: no global rule; only `granted` ids are grant-covered. */
function teamScopedContext(granted: string[]): RpcContext {
  const base = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "incident" }),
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

describe("incident router bulkDeleteIncidents", () => {
  it("deletes only authorized ids and reports forbidden/notFound/error per id", async () => {
    const { router, deleteIncident } = buildRouter();
    const ctx = teamScopedContext(["inc-ok", "inc-missing", "inc-throw"]);

    const { results } = await call(
      router.bulkDeleteIncidents,
      { ids: ["inc-ok", "inc-missing", "inc-throw", "inc-forbidden"] },
      { context: ctx },
    );

    const byId = Object.fromEntries(results.map((r) => [r.id, r.status]));
    expect(byId["inc-ok"]).toBe("deleted");
    expect(byId["inc-missing"]).toBe("notFound");
    expect(byId["inc-throw"]).toBe("error");
    expect(byId["inc-forbidden"]).toBe("forbidden");

    // The unauthorized id was NEVER passed to the service (never-fail-open).
    const deletedIds = deleteIncident.mock.calls.map((c) => c[0]);
    expect(deletedIds).not.toContain("inc-forbidden");
    expect(deletedIds).toContain("inc-ok");
  });

  it("removes the follows of each deleted incident, and only those", async () => {
    const { router, removeNotificationResource } = buildRouter();
    const ctx = teamScopedContext(["inc-ok", "inc-missing", "inc-throw"]);

    await call(
      router.bulkDeleteIncidents,
      { ids: ["inc-ok", "inc-missing", "inc-throw", "inc-forbidden"] },
      { context: ctx },
    );

    expect(removeNotificationResource).toHaveBeenCalledTimes(1);
    expect(removeNotificationResource).toHaveBeenCalledWith({
      targetTypeId: incidentTarget.id,
      resourceKey: "inc-ok",
    });
  });

  it("reports every id forbidden when the caller has no grants at all", async () => {
    const { router, deleteIncident } = buildRouter();
    const ctx = teamScopedContext([]); // no grants

    const { results } = await call(
      router.bulkDeleteIncidents,
      { ids: ["inc-ok", "inc-throw"] },
      { context: ctx },
    );

    expect(results.every((r) => r.status === "forbidden")).toBe(true);
    expect(deleteIncident).not.toHaveBeenCalled();
  });
});

describe("incident router resolveIncident notification", () => {
  it("notifies followers of the incident with its affected systems as parents", async () => {
    const { router, notifyFollowers } = buildRouter();
    const ctx = teamScopedContext(["inc-ok"]);

    await call(router.resolveIncident, { id: "inc-ok" }, { context: ctx });

    const payload = (
      notifyFollowers.mock.calls[0] as unknown[] | undefined
    )?.[0] as { alertTypeId?: string; about?: unknown } | undefined;
    expect(payload?.alertTypeId).toBe(incidentAlertType.id);
    expect(payload?.about).toEqual([
      {
        targetTypeId: incidentTarget.id,
        resourceKey: "inc-ok",
        parents: [
          { targetTypeId: catalogSystemTarget.id, resourceKey: "sys-1" },
        ],
      },
    ]);
  });

  it("carries the resolution note into the follower notification body", async () => {
    const { router, notifyFollowers } = buildRouter();
    const ctx = teamScopedContext(["inc-ok"]);

    await call(
      router.resolveIncident,
      { id: "inc-ok", message: "Root cause fixed and services restored" },
      { context: ctx },
    );

    expect(notifyFollowers).toHaveBeenCalledTimes(1);
    const payload = (
      notifyFollowers.mock.calls[0] as unknown[] | undefined
    )?.[0] as { body?: string } | undefined;
    expect(payload?.body).toContain("has been resolved");
    // The operator's resolution note must reach followers, not be dropped.
    expect(payload?.body).toContain("Root cause fixed and services restored");
  });
});

/** The `{ id, payload }` of every hook the router emitted, in order. */
function emittedHooks(
  emit: ReturnType<typeof buildRouter>["emit"],
): Array<{ id: string; payload: Record<string, unknown> }> {
  return (emit.mock.calls as unknown[][]).map((args) => {
    const emitted = args[0] as {
      hook: { id: string };
      payload: Record<string, unknown>;
    };
    return { id: emitted.hook.id, payload: emitted.payload };
  });
}

describe("incident router addUpdate for readers without an account", () => {
  it("sends the text of a public update, and nothing of a signed-in-only note", async () => {
    for (const visibility of ["public", "logged_in"] as const) {
      const { router, notifyFollowers } = buildRouter();
      await call(
        router.addUpdate,
        { incidentId: "inc-ok", message: "Root cause: customer X", visibility },
        { context: teamScopedContext(["inc-ok"]) },
      );
      const [payload] = notifyFollowers.mock.calls[0] as unknown as [
        { body: string; externalBody: string | null },
      ];
      expect(payload.body).toContain("customer X");
      expect(payload.externalBody).toBe(
        visibility === "public" ? payload.body : null,
      );
    }
  });
});

describe("incident lifecycle emission", () => {
  it("an override-only update emits core.resource.updated and incident.incident.updated (SLO reconciles downtime)", async () => {
    // The reactive `incident` entity state is {status, severity, systemIds}, so
    // adding a healthOverride with no other change emits no entity change.
    // These hooks MUST still fire so SLO can open/close incident-forced
    // downtime.
    const { router, emit } = buildRouter();
    const ctx = teamScopedContext(["inc-ok"]);

    await call(
      router.updateIncident,
      { id: "inc-ok", healthOverride: "degraded" },
      { context: ctx },
    );

    const hooks = emittedHooks(emit);
    expect(hooks.map((h) => h.id)).toEqual([
      "core.resource.updated",
      "incident.incident.updated",
    ]);
    expect(hooks[0]!.payload).toEqual({
      resourceType: incidentResourceTypes.incident,
      ids: ["inc-ok"],
      changedFields: ["healthOverride"],
    });
    expect(hooks[1]!.payload).toEqual({
      incidentId: "inc-ok",
      systemIds: ["sys-1"],
      status: "investigating",
      severity: "major",
      changedFields: ["healthOverride"],
    });
    expect(incidentHooks.updated.payload.safeParse(hooks[1]!.payload).success).toBe(true);
  });

  it("an update that changes nothing emits nothing", async () => {
    const { router, emit } = buildRouter();
    await call(
      router.updateIncident,
      { id: "inc-ok", healthOverride: null },
      { context: teamScopedContext(["inc-ok"]) },
    );
    expect(emit).not.toHaveBeenCalled();
  });

  it("a failing update emits nothing", async () => {
    const { router, emit, updateIncident } = buildRouter();
    updateIncident.mockImplementationOnce(async () => {
      throw new Error("db exploded");
    });
    await expect(
      call(
        router.updateIncident,
        { id: "inc-ok", severity: "critical" },
        { context: teamScopedContext(["inc-ok"]) },
      ),
    ).rejects.toThrow();
    expect(emit).not.toHaveBeenCalled();
  });

  it("resolve emits core.resource.updated (status, updates) and incident.incident.resolved", async () => {
    const { router, emit } = buildRouter();
    await call(
      router.resolveIncident,
      { id: "inc-ok" },
      { context: teamScopedContext(["inc-ok"]) },
    );
    const hooks = emittedHooks(emit);
    expect(hooks.map((h) => h.id)).toEqual([
      "core.resource.updated",
      "incident.incident.resolved",
    ]);
    expect(hooks[0]!.payload.changedFields).toEqual(["status", "updates"]);
    expect(hooks[1]!.payload).toEqual({
      incidentId: "inc-ok",
      systemIds: ["sys-1"],
      status: "resolved",
      severity: "major",
    });
    expect(incidentHooks.resolved.payload.safeParse(hooks[1]!.payload).success).toBe(true);
  });

  it("bulk resolve emits resolved only for the ids it resolved", async () => {
    const { router, emit } = buildRouter();
    await call(
      router.bulkResolveIncidents,
      { ids: ["inc-ok", "inc-missing", "inc-throw", "inc-forbidden"] },
      { context: teamScopedContext(["inc-ok", "inc-missing", "inc-throw"]) },
    );
    const resolved = emittedHooks(emit).filter(
      (h) => h.id === "incident.incident.resolved",
    );
    expect(resolved.map((h) => h.payload.incidentId)).toEqual(["inc-ok"]);
  });

  it("delete emits core.resource.deleted and incident.incident.deleted, and nothing for a missing id", async () => {
    const { router, emit } = buildRouter();
    const ctx = teamScopedContext(["inc-ok", "inc-missing"]);
    await call(router.deleteIncident, { id: "inc-missing" }, { context: ctx });
    expect(emit).not.toHaveBeenCalled();

    await call(router.deleteIncident, { id: "inc-ok" }, { context: ctx });
    const hooks = emittedHooks(emit);
    expect(hooks.map((h) => h.id)).toEqual([
      "core.resource.deleted",
      "incident.incident.deleted",
    ]);
    expect(hooks[0]!.payload).toEqual({
      resourceType: incidentResourceTypes.incident,
      ids: ["inc-ok"],
    });
    expect(incidentHooks.deleted.payload.safeParse(hooks[1]!.payload).success).toBe(true);
  });

  it("bulk delete emits deleted only for the ids it deleted", async () => {
    const { router, emit } = buildRouter();
    await call(
      router.bulkDeleteIncidents,
      { ids: ["inc-ok", "inc-missing", "inc-throw", "inc-forbidden"] },
      { context: teamScopedContext(["inc-ok", "inc-missing", "inc-throw"]) },
    );
    const deleted = emittedHooks(emit).filter(
      (h) => h.id === "incident.incident.deleted",
    );
    expect(deleted.map((h) => h.payload.incidentId)).toEqual(["inc-ok"]);
  });
});

describe("incident lifecycle emission for timeline, link and create writes", () => {
  it("create emits core.resource.created and incident.incident.created", async () => {
    const { router, emit } = buildRouter();
    await call(
      router.createIncident,
      {
        title: "DB down",
        severity: "major",
        systemIds: ["sys-1"],
        suppressNotifications: false,
      },
      { context: teamScopedContext(["inc-ok"]) },
    );
    const hooks = emittedHooks(emit);
    expect(hooks.map((h) => h.id)).toEqual([
      "core.resource.created",
      "incident.incident.created",
    ]);
    expect(incidentHooks.created.payload.safeParse(hooks[1]!.payload).success).toBe(true);
  });

  it("a failing create emits nothing", async () => {
    const { router, emit, createIncident } = buildRouter();
    createIncident.mockImplementationOnce(async () => {
      throw new Error("db exploded");
    });
    await expect(
      call(
        router.createIncident,
        { title: "DB down", severity: "major", systemIds: ["sys-1"], suppressNotifications: false },
        { context: teamScopedContext([]) },
      ),
    ).rejects.toThrow();
    expect(emit).not.toHaveBeenCalled();
  });

  it("an update that moves the status to resolved emits incident.incident.resolved", async () => {
    const { router, emit } = buildRouter();
    await call(
      router.addUpdate,
      { incidentId: "inc-ok", message: "Fixed", statusChange: "resolved" },
      { context: teamScopedContext(["inc-ok"]) },
    );
    const hooks = emittedHooks(emit);
    expect(hooks.map((h) => h.id)).toEqual([
      "core.resource.updated",
      "incident.incident.resolved",
    ]);
    expect(hooks[0]!.payload.changedFields).toEqual(["status", "updates"]);
  });

  it("a message-only update is an update of the timeline", async () => {
    const { router, emit } = buildRouter();
    await call(
      router.addUpdate,
      { incidentId: "inc-ok", message: "Still looking" },
      { context: teamScopedContext(["inc-ok"]) },
    );
    const hooks = emittedHooks(emit);
    expect(hooks.map((h) => h.id)).toEqual([
      "core.resource.updated",
      "incident.incident.updated",
    ]);
    expect(hooks[1]!.payload.changedFields).toEqual(["updates"]);
  });

  it("a failing timeline write emits nothing", async () => {
    const { router, emit, addUpdate } = buildRouter();
    addUpdate.mockImplementationOnce(async () => {
      throw new Error("db exploded");
    });
    await expect(
      call(
        router.addUpdate,
        { incidentId: "inc-ok", message: "x" },
        { context: teamScopedContext(["inc-ok"]) },
      ),
    ).rejects.toThrow();
    expect(emit).not.toHaveBeenCalled();
  });

  it("deleting an update emits an update of the timeline", async () => {
    const { router, emit, getIncident } = buildRouter();
    getIncident.mockImplementationOnce(async (id: string) => ({
      ...makeIncident(id),
      updates: [{ id: "upd-1" }],
    }));
    await call(
      router.deleteUpdate,
      { incidentId: "inc-ok", id: "upd-1" },
      { context: teamScopedContext(["inc-ok"]) },
    );
    expect(emittedHooks(emit).map((h) => h.id)).toEqual([
      "core.resource.updated",
      "incident.incident.updated",
    ]);
  });

  it("adding and removing a link emits an update of the links", async () => {
    const { router, emit } = buildRouter();
    const context = teamScopedContext(["inc-ok"]);
    await call(
      router.addLink,
      { incidentId: "inc-ok", label: "Runbook", url: "https://example.com/runbook" },
      { context },
    );
    await call(router.removeLink, { incidentId: "inc-ok", id: "link-1" }, { context });
    const updated = emittedHooks(emit).filter(
      (h) => h.id === "core.resource.updated",
    );
    expect(updated.map((h) => h.payload.changedFields)).toEqual([
      ["links"],
      ["links"],
    ]);
  });
});

describe("incident lifecycle events are recorded in the write's transaction", () => {
  /** Every `emit` call of the router, with the `tx` it was handed. */
  const txsOf = (emit: ReturnType<typeof buildRouter>["emit"]) =>
    (emit.mock.calls as unknown[][]).map((args) => (args[0] as { tx?: unknown }).tx);

  it("every write path hands the SAME tx the write used to every emit", async () => {
    const { router, emit } = buildRouter();
    const context = teamScopedContext(["inc-ok", "inc-del"]);
    PRESENT.add("inc-del");
    try {
      await call(
        router.createIncident,
        { title: "t", severity: "major", systemIds: ["sys-1"], suppressNotifications: false },
        { context },
      );
      await call(router.updateIncident, { id: "inc-ok", severity: "critical" }, { context });
      await call(router.addUpdate, { incidentId: "inc-ok", message: "m" }, { context });
      await call(router.resolveIncident, { id: "inc-ok" }, { context });
      await call(
        router.addLink,
        { incidentId: "inc-ok", label: "l", url: "https://example.com/x" },
        { context },
      );
      await call(router.removeLink, { incidentId: "inc-ok", id: "link-1" }, { context });
      await call(router.deleteIncident, { id: "inc-del" }, { context });
    } finally {
      PRESENT.delete("inc-del");
    }
    const txs = txsOf(emit);
    // Two hooks (core.resource.* + incident.incident.*) per write.
    expect(txs).toHaveLength(14);
    expect(txs.every((tx) => tx === TX)).toBe(true);
  });

  it("records nothing outside the write: a service that never ran the hook leaves emit untouched", async () => {
    const { router, emit, resolveIncident } = buildRouter();
    resolveIncident.mockImplementationOnce(async () => ({
      incident: makeIncident("inc-ok", "resolved"),
      resolved: true,
    }));
    await call(
      router.resolveIncident,
      { id: "inc-ok" },
      { context: teamScopedContext(["inc-ok"]) },
    );
    expect(emit).not.toHaveBeenCalled();
  });

  it("a write that fails after recording rejects the request (the event rolls back with it)", async () => {
    const { router, resolveIncident } = buildRouter();
    resolveIncident.mockImplementationOnce(
      async (_id: string, _message?: string, _userId?: string, options?: WriteOptions) => {
        await recordInTransaction(options, makeIncident("inc-ok", "resolved"));
        throw new Error("commit failed");
      },
    );
    await expect(
      call(
        router.resolveIncident,
        { id: "inc-ok" },
        { context: teamScopedContext(["inc-ok"]) },
      ),
    ).rejects.toThrow("commit failed");
  });
});

describe("incident router bulkResolveIncidents", () => {
  it("resolves only authorized ids and reports forbidden/notFound/error per id", async () => {
    const { router, resolveIncident } = buildRouter();
    const ctx = teamScopedContext(["inc-ok", "inc-missing", "inc-throw"]);

    const { results } = await call(
      router.bulkResolveIncidents,
      {
        ids: ["inc-ok", "inc-missing", "inc-throw", "inc-forbidden"],
        message: "batch resolve",
      },
      { context: ctx },
    );

    const byId = Object.fromEntries(results.map((r) => [r.id, r.status]));
    expect(byId["inc-ok"]).toBe("resolved");
    expect(byId["inc-missing"]).toBe("notFound");
    expect(byId["inc-throw"]).toBe("error");
    expect(byId["inc-forbidden"]).toBe("forbidden");

    const resolvedIds = resolveIncident.mock.calls.map((c) => c[0]);
    expect(resolvedIds).not.toContain("inc-forbidden");
    expect(resolvedIds).toContain("inc-ok");
  });
});

/**
 * `resolveIncidentRefs` backs viewability-aware mention rendering: a `#`
 * reference becomes a link only when the reader may actually open the target.
 *
 * These drive the REAL procedure through `call`, so the contract's
 * `listFilter` read scope is resolved by the middleware. That matters as much as
 * the handler body - the handler establishes existence and the scope turns
 * "exists" into "and you may read it". A regression that stopped applying the
 * scope would silently link every incident in the estate to a team-scoped
 * reader.
 */
describe("incident router resolveIncidentRefs", () => {
  it("returns only ids the team-scoped caller may READ", async () => {
    const { router } = buildRouter();
    const ctx = teamScopedContext(["inc-ok"]);

    const { incidents } = await call(
      router.resolveIncidentRefs,
      { ids: ["inc-ok", "inc-throw"] },
      { context: ctx },
    );

    // Both exist; only "inc-ok" is granted.
    expect(incidents).toEqual([{ id: "inc-ok" }]);
  });

  it("omits an id that does not exist, even when granted", async () => {
    // A reference to a DELETED incident must not become a link either.
    const { router } = buildRouter();
    const ctx = teamScopedContext(["inc-ok", "inc-missing"]);

    const { incidents } = await call(
      router.resolveIncidentRefs,
      { ids: ["inc-ok", "inc-missing"] },
      { context: ctx },
    );

    expect(incidents).toEqual([{ id: "inc-ok" }]);
  });

  it("makes an unreadable incident indistinguishable from a missing one", async () => {
    // Both come back as simple absence - no error, no title, nothing that
    // confirms the unreadable incident exists.
    const { router } = buildRouter();
    const ctx = teamScopedContext([]);

    const { incidents } = await call(
      router.resolveIncidentRefs,
      { ids: ["inc-ok", "inc-missing"] },
      { context: ctx },
    );

    expect(incidents).toEqual([]);
  });

  it("discloses nothing beyond the id", async () => {
    // The label already lives in the authored markdown, so the response has no
    // reason to carry titles - and must not, since it is reached by anyone who
    // can read ANY incident.
    const { router } = buildRouter();
    const ctx = teamScopedContext(["inc-ok"]);

    const { incidents } = await call(
      router.resolveIncidentRefs,
      { ids: ["inc-ok"] },
      { context: ctx },
    );

    expect(Object.keys(incidents[0] ?? {})).toEqual(["id"]);
  });

  it("accepts an empty id list without querying", async () => {
    const { router, findExistingIncidentIds } = buildRouter();
    const ctx = teamScopedContext(["inc-ok"]);

    const { incidents } = await call(
      router.resolveIncidentRefs,
      { ids: [] },
      { context: ctx },
    );

    expect(incidents).toEqual([]);
    expect(findExistingIncidentIds).toHaveBeenCalledWith([]);
  });

  it("rejects an id list beyond the contract's bound", async () => {
    // The input is reachable by any reader, so the batch size is capped rather
    // than letting one request probe the whole estate.
    const { router } = buildRouter();
    const ctx = teamScopedContext(["inc-ok"]);

    await expect(
      call(
        router.resolveIncidentRefs,
        { ids: Array.from({ length: 201 }, (_, i) => `inc-${i}`) },
        { context: ctx },
      ),
    ).rejects.toThrow();
  });
});

/** Global reader: holds incident.incident.read; `visible` are the non-private ids. */
function globalReaderContext(visible: string[]): RpcContext {
  const base = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "incident" }),
    user: { type: "user", id: "u1", accessRules: ["incident.incident.read"] },
  });
  return {
    ...base,
    auth: {
      ...base.auth,
      listAccessibleObjectIds: (p: { objectIds: string[] }) =>
        Promise.resolve(p.objectIds.filter((id) => visible.includes(id))),
    },
  };
}

describe("incident router getIncident by INC reference", () => {
  it("resolves INC-<n> to the incident and returns it with its reference", async () => {
    const { router, getIncident } = buildRouter();
    const result = await call(
      router.getIncident,
      { id: "INC-1" },
      { context: globalReaderContext(["inc-ok", "INC-1"]) },
    );
    expect(result?.id).toBe("inc-ok");
    expect(getIncident).toHaveBeenCalledWith("inc-ok");
  });

  it("returns null for an unknown reference", async () => {
    const { router, getIncident } = buildRouter();
    const result = await call(
      router.getIncident,
      { id: "INC-99" },
      { context: globalReaderContext(["INC-99"]) },
    );
    expect(result).toBeNull();
    expect(getIncident).not.toHaveBeenCalled();
  });

  it("re-checks read on the RESOLVED incident: a team-private one stays hidden", async () => {
    const { router, getIncident } = buildRouter();
    // The middleware passes the reference string, but inc-throw is not
    // visible to this global reader (team-private, not a member).
    const result = await call(
      router.getIncident,
      { id: "INC-2" },
      { context: globalReaderContext(["inc-ok", "INC-2"]) },
    );
    expect(result).toBeNull();
    expect(getIncident).not.toHaveBeenCalled();
  });

  it("still accepts the plain incident id", async () => {
    const { router, findIncidentIdByNumber } = buildRouter();
    const result = await call(
      router.getIncident,
      { id: "inc-ok" },
      { context: globalReaderContext(["inc-ok"]) },
    );
    expect(result?.id).toBe("inc-ok");
    expect(findIncidentIdByNumber).not.toHaveBeenCalled();
  });
});

describe("incident router: who wrote an update", () => {
  const update = (id: string, createdBy: string) => ({
    id,
    incidentId: "inc-ok",
    message: id,
    visibility: "public" as const,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    createdBy,
  });
  const updates = [update("own", "u1"), update("other", "u2")];
  const callerWith = (rules: string[]): RpcContext => {
    const base = createMockRpcContext({
      pluginMetadata: testPluginMetadata({ pluginId: "incident" }),
      user: { type: "user", id: "u1", accessRules: ["incident.incident.read", ...rules] },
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
    built.getIncident.mockImplementation(
      async (id: string) => ({ ...makeIncident(id), updates }) as never,
    );
    built.getBulkIncidentUpdates.mockImplementation(async () => ({ "inc-ok": updates }));
    built.getUserById.mockImplementation(async ({ userId }) => ({ name: `Name of ${userId}` }));
    return built;
  };

  it("is not told to a reader, except for their own updates", async () => {
    const { router, getUserById } = routerWithUpdates();
    const context = callerWith([]);
    const single = await call(router.getIncident, { id: "inc-ok" }, { context });
    const bulk = await call(router.getBulkIncidentUpdates, { incidentIds: ["inc-ok"] }, { context });
    for (const list of [single?.updates, bulk.updates["inc-ok"]]) {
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
      router.getIncident,
      { id: "inc-ok" },
      { context: callerWith(["incident.incident.manage"]) },
    );
    expect(single?.updates.map((u) => u.createdByName)).toEqual(["Name of u1", "Name of u2"]);
  });
});

describe("incident router resolving a resolved incident", () => {
  it("reports it and tells nobody", async () => {
    const { router, resolveIncident, notifyFollowers } = buildRouter();
    resolveIncident.mockImplementation(async () => ({
      incident: makeIncident("inc-ok", "resolved"),
      resolved: false,
    }));
    const { results } = await call(
      router.bulkResolveIncidents,
      { ids: ["inc-ok"] },
      { context: teamScopedContext(["inc-ok"]) },
    );
    expect(results).toEqual([{ id: "inc-ok", status: "alreadyResolved" }]);
    expect(notifyFollowers).not.toHaveBeenCalled();
  });
});
