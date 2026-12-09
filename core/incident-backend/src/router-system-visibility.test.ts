import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import { createMockRpcContext } from "@checkstack/backend-api/test-utils";
import { createRouter } from "./router";

/**
 * Private systems propagate to incidents: an incident attached ONLY to a
 * team-private system is hidden from a caller who holds the global incident
 * read rule but cannot read that system; a multi-system incident is visible
 * when ANY linked system is readable (maintainer decision).
 */

const LINKS = new Map<string, string[]>([
  ["inc-private", ["sys-private"]],
  ["inc-public", ["sys-a"]],
  ["inc-mixed", ["sys-private", "sys-a"]],
]);

function detail(id: string) {
  return {
    id,
    number: 1,
    reference: "INC-1",
    title: id,
    status: "investigating",
    severity: "major",
    suppressNotifications: false,
    healthOverride: null,
    systemIds: LINKS.get(id) ?? [],
    createdAt: new Date(),
    updatedAt: new Date(),
    updates: [],
    links: [],
  };
}

function build() {
  const listIncidents = mock(async (filters?: { ids?: string[] }) =>
    (filters?.ids ?? []).map((id) => detail(id)),
  );
  const service = {
    listIncidentIds: async () => ["inc-private", "inc-public", "inc-mixed"],
    listIncidents,
    findExistingIncidentIds: async (ids: string[]) => ids,
    getIncident: async (id: string) => detail(id),
    getBulkIncidentUpdates: mock(async (ids: string[]) =>
      Object.fromEntries(ids.map((id) => [id, []])),
    ),
    findIncidentIdByNumber: async () => undefined,
    listSystemIdsByIncident: async (ids: string[]) =>
      new Map(ids.filter((id) => LINKS.has(id)).map((id) => [id, LINKS.get(id)!])),
  };
  const router = createRouter({
    service: service as unknown as Parameters<typeof createRouter>[0]["service"],
    signalService: {} as never,
    eventBus: {} as never,
    catalogClient: {} as never,
    notificationClient: {} as never,
    authClient: { getUserById: async () => undefined } as never,
    logger: createMockRpcContext().logger,
    cache: {
      wrapList: async (_f: unknown, loader: () => Promise<string[]>) => loader(),
      wrapIncident: (_id: string, load: () => Promise<unknown>) => load(),
    } as unknown as Parameters<typeof createRouter>[0]["cache"],
  });
  return { router, service };
}

/** A global incident reader who is NOT on the team that owns sys-private. */
function outsider() {
  const base = createMockRpcContext({
    pluginMetadata: { pluginId: "incident" },
    user: {
      type: "user",
      id: "u1",
      accessRules: ["incident.incident.read", "catalog.system.read"],
    },
  });
  return {
    ...base,
    auth: {
      ...base.auth,
      // Incidents themselves are readable; only sys-private is hidden.
      listAccessibleObjectIds: async (p: { objectIds: string[] }) =>
        p.objectIds.filter((id) => id !== "sys-private"),
    },
  };
}

describe("incident reads honour private systems", () => {
  it("listIncidents omits an incident attached only to a private system", async () => {
    const { router } = build();
    const out = await call(router.listIncidents, {}, { context: outsider() });
    expect(out.items.map((i) => i.id).sort()).toEqual([
      "inc-mixed",
      "inc-public",
    ]);
    expect(out.total).toBe(2);
  });

  it("getIncident returns null for a private-only incident, the record otherwise", async () => {
    const { router } = build();
    const context = outsider();
    expect(
      await call(router.getIncident, { id: "inc-private" }, { context }),
    ).toBeNull();
    expect(
      (await call(router.getIncident, { id: "inc-mixed" }, { context }))?.id,
    ).toBe("inc-mixed");
  });

  it("resolveIncidentRefs does not confirm a private-only incident", async () => {
    const { router } = build();
    const out = await call(
      router.resolveIncidentRefs,
      { ids: ["inc-private", "inc-public"] },
      { context: outsider() },
    );
    expect(out.incidents).toEqual([{ id: "inc-public" }]);
  });

  it("getBulkIncidentUpdates never loads updates of a private-only incident", async () => {
    const { router, service } = build();
    await call(
      router.getBulkIncidentUpdates,
      { incidentIds: ["inc-private", "inc-public"] },
      { context: outsider() },
    );
    expect(service.getBulkIncidentUpdates.mock.calls[0]?.[0]).toEqual([
      "inc-public",
    ]);
  });

  it("a member of the private system's team still sees the incident", async () => {
    const { router } = build();
    const base = outsider();
    const member = {
      ...base,
      auth: {
        ...base.auth,
        listAccessibleObjectIds: async (p: { objectIds: string[] }) => p.objectIds,
      },
    };
    expect(
      (await call(router.getIncident, { id: "inc-private" }, { context: member }))
        ?.id,
    ).toBe("inc-private");
  });
});
