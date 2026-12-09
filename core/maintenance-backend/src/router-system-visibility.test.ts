import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { createRouter } from "./router";

/**
 * Private systems propagate to maintenances: one attached ONLY to a
 * team-private system is hidden from a caller who holds the global maintenance
 * read rule but cannot read that system; a multi-system maintenance is visible
 * when ANY linked system is readable (maintainer decision).
 */

const LINKS = new Map<string, string[]>([
  ["m-private", ["sys-private"]],
  ["m-public", ["sys-a"]],
  ["m-mixed", ["sys-private", "sys-a"]],
]);

function detail(id: string) {
  return {
    id,
    title: id,
    status: "scheduled",
    suppressNotifications: false,
    startAt: new Date(),
    endAt: new Date(),
    systemIds: LINKS.get(id) ?? [],
    createdAt: new Date(),
    updatedAt: new Date(),
    updates: [],
    links: [],
  };
}

function build() {
  const service = {
    listMaintenanceIds: async () => ["m-private", "m-public", "m-mixed"],
    listMaintenances: mock(async (filters?: { ids?: string[] }) =>
      (filters?.ids ?? []).map((id) => detail(id)),
    ),
    findExistingMaintenanceIds: async (ids: string[]) => ids,
    getMaintenance: async (id: string) => detail(id),
    getBulkMaintenanceUpdates: mock(async (ids: string[]) =>
      Object.fromEntries(ids.map((id) => [id, []])),
    ),
    listSystemIdsByMaintenance: async (ids: string[]) =>
      new Map(ids.filter((id) => LINKS.has(id)).map((id) => [id, LINKS.get(id)!])),
  };
  const router = createRouter({
    service: service as unknown as Parameters<typeof createRouter>[0]["service"],
    signalService: {} as never,
    catalogClient: {} as never,
    notificationClient: {} as never,
    authClient: { getUserById: async () => undefined } as never,
    logger: createMockRpcContext().logger,
    cache: {
      wrapList: async (_f: unknown, loader: () => Promise<string[]>) => loader(),
      wrapMaintenance: (_id: string, load: () => Promise<unknown>) => load(),
    } as unknown as Parameters<typeof createRouter>[0]["cache"],
    entityHandle: {} as never,
  });
  return { router, service };
}

function outsider() {
  const base = createMockRpcContext({
    pluginMetadata: { pluginId: "maintenance" },
    user: {
      type: "user",
      id: "u1",
      accessRules: ["maintenance.maintenance.read", "catalog.system.read"],
    },
  });
  return {
    ...base,
    auth: {
      ...base.auth,
      // Maintenances themselves are readable; only sys-private is hidden.
      listAccessibleObjectIds: async (p: { objectIds: string[] }) =>
        p.objectIds.filter((id) => id !== "sys-private"),
    },
  };
}

describe("maintenance reads honour private systems", () => {
  it("listMaintenances omits a maintenance attached only to a private system", async () => {
    const { router } = build();
    const out = await call(router.listMaintenances, {}, { context: outsider() });
    expect(out.items.map((m) => m.id).sort()).toEqual(["m-mixed", "m-public"]);
    expect(out.total).toBe(2);
  });

  it("getMaintenance returns null for a private-only maintenance, the record otherwise", async () => {
    const { router } = build();
    const context = outsider();
    expect(
      await call(router.getMaintenance, { id: "m-private" }, { context }),
    ).toBeNull();
    expect(
      (await call(router.getMaintenance, { id: "m-mixed" }, { context }))?.id,
    ).toBe("m-mixed");
  });

  it("resolveMaintenanceRefs does not confirm a private-only maintenance", async () => {
    const { router } = build();
    const out = await call(
      router.resolveMaintenanceRefs,
      { ids: ["m-private", "m-public"] },
      { context: outsider() },
    );
    expect(out.maintenances).toEqual([{ id: "m-public" }]);
  });

  it("getBulkMaintenanceUpdates never loads updates of a private-only maintenance", async () => {
    const { router, service } = build();
    await call(
      router.getBulkMaintenanceUpdates,
      { maintenanceIds: ["m-private", "m-public"] },
      { context: outsider() },
    );
    expect(service.getBulkMaintenanceUpdates.mock.calls[0]?.[0]).toEqual([
      "m-public",
    ]);
  });
});
