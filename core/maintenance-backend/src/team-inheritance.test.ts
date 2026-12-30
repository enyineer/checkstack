import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  evaluateAccess,
  type ObjectAccessAction,
  filterIdsByReadScope,
  type ObjectTuple,
  type ReadScope, testPluginMetadata } from "@checkstack/common";
import { createRouter } from "./router";

/**
 * Team access inheritance for maintenances, end to end through the REAL router
 * and the platform `autoAuthMiddleware`. The auth service is a fake whose
 * verdicts come from the SAME pure `evaluateAccess` the auth backend runs, over
 * an in-memory world of relation tuples and maintenance -> system links.
 *
 * Edge under test: maintenance.maintenance -> catalog.system, `operational`
 * (read/operate/manage: ANY linked system). Rule levels: Responder works a
 * maintenance (updates, close, links); Editor schedules, edits and deletes.
 */

const SYSTEM = "catalog.system";
const MAINTENANCE = "maintenance.maintenance";

interface World {
  tuples: Map<string, ObjectTuple[]>;
  links: Map<string, string[]>;
  teams: Map<string, string[]>;
}

function team(id: string, relation: string): ObjectTuple {
  return { relation, subjectType: "team", subjectId: id };
}
const PRIVATE: ObjectTuple = {
  relation: "private",
  subjectType: "public",
  subjectId: "*",
};

function newWorld(): World {
  return { tuples: new Map(), links: new Map(), teams: new Map() };
}

function decide({
  world,
  userId,
  type,
  id,
  action,
  hasGlobalAccess,
}: {
  world: World;
  userId: string;
  type: string;
  id: string;
  action: ObjectAccessAction;
  hasGlobalAccess: boolean;
}): boolean {
  const parents = type === MAINTENANCE ? (world.links.get(id) ?? []) : [];
  return evaluateAccess({
    tuples: world.tuples.get(`${type}:${id}`) ?? [],
    userTeamIds: world.teams.get(userId) ?? [],
    action,
    hasGlobalAccess,
    inherited:
      parents.length > 0
        ? {
            kind: "operational",
            parents: parents.map((p) => ({
              id: p,
              tuples: world.tuples.get(`${SYSTEM}:${p}`) ?? [],
            })),
          }
        : undefined,
  });
}

const ROLE_LEVEL: Record<string, string[]> = {
  read: ["viewer", "responder", "editor", "owner"],
  operate: ["responder", "editor", "owner"],
  manage: ["editor", "owner"],
};

interface CheckArgs {
  userId: string;
  objectType: string;
  action: ObjectAccessAction;
  hasGlobalAccess: boolean;
}

function fakeAuth(world: World) {
  const base = createMockRpcContext().auth;
  return {
    ...base,
    getAnonymousAccessRules: () => Promise.resolve([] as string[]),
    check: ({ objectId, ...a }: CheckArgs & { objectId: string }) =>
      Promise.resolve({
        hasAccess: decide({
          world,
          userId: a.userId,
          type: a.objectType,
          id: objectId,
          action: a.action,
          hasGlobalAccess: a.hasGlobalAccess,
        }),
      }),
    listAccessibleObjectIds: ({
      objectIds,
      ...a
    }: CheckArgs & { objectIds: string[] }) =>
      Promise.resolve(
        objectIds.filter((id) =>
          decide({
            world,
            userId: a.userId,
            type: a.objectType,
            id,
            action: a.action,
            hasGlobalAccess: a.hasGlobalAccess,
          }),
        ),
      ),
    // The caller's read scope, shaped like `RelationTupleStore.resolveReadScope`:
    // a global-rule holder sees everything except what the decision engine hides
    // from them; anyone else sees exactly the objects their team roles reach.
    resolveReadScope: (a: CheckArgs) => {
      const known = new Set<string>();
      for (const key of world.tuples.keys()) {
        const [type, id] = key.split(":");
        if (type === a.objectType && id) known.add(id);
      }
      if (a.objectType === MAINTENANCE) for (const id of world.links.keys()) known.add(id);
      const visible = [...known].filter((id) =>
        decide({
          world,
          userId: a.userId,
          type: a.objectType,
          id,
          action: a.action,
          hasGlobalAccess: a.hasGlobalAccess,
        }),
      );
      return Promise.resolve(
        a.hasGlobalAccess
          ? {
              kind: "all" as const,
              except: [...known].filter((id) => !visible.includes(id)),
            }
          : { kind: "ids" as const, ids: visible },
      );
    },
    hasAnyTypeGrant: ({
      userId,
      objectType,
      action,
    }: {
      userId: string;
      objectType: string;
      action: "read" | "operate" | "manage";
    }) => {
      const mine = new Set(world.teams.get(userId) ?? []);
      const types =
        objectType === MAINTENANCE ? [MAINTENANCE, SYSTEM] : [objectType];
      let hasGrant = false;
      for (const [key, tuples] of world.tuples) {
        if (!types.includes(key.split(":")[0]!)) continue;
        if (
          tuples.some(
            (t) =>
              t.subjectType === "team" &&
              mine.has(t.subjectId) &&
              ROLE_LEVEL[action]!.includes(t.relation),
          )
        ) {
          hasGrant = true;
        }
      }
      return Promise.resolve({ hasGrant });
    },
    authorizeCreate: ({
      requestedTeamId,
      hasGlobalManage,
      alreadyAuthorized,
    }: {
      requestedTeamId?: string;
      hasGlobalManage: boolean;
      alreadyAuthorized: boolean;
    }) =>
      hasGlobalManage || alreadyAuthorized
        ? Promise.resolve({
            ownerTeamId: requestedTeamId ?? null,
            isPrivate: false,
          })
        : Promise.reject(new Error("FORBIDDEN")),
    setOwner: mock(() => Promise.resolve()),
  };
}

function maintenance({
  id,
  status = "scheduled",
  systemIds,
}: {
  id: string;
  status?: string;
  systemIds: string[];
}) {
  return {
    id,
    title: `Maintenance ${id}`,
    status,
    suppressNotifications: false,
    startAt: new Date("2026-01-01T00:00:00Z"),
    endAt: new Date("2026-01-01T01:00:00Z"),
    systemIds,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    updates: [],
    links: [],
  };
}

function build({ world }: { world: World }) {
  const rows = new Map<string, ReturnType<typeof maintenance>>();
  const linksChanged = mock(async () => {});
  const service = {
    createMaintenance: mock(
      async (input: { systemIds: string[] }, id: string) => {
        const created = maintenance({ id, systemIds: input.systemIds });
        rows.set(id, created);
        world.links.set(id, input.systemIds);
        return created;
      },
    ),
    getMaintenance: mock(async (id: string) => rows.get(id)),
    getManyEntityStates: async () => ({}),
    updateMaintenance: mock(async (input: { id: string }) => rows.get(input.id)),
    closeMaintenance: mock(async (id: string) => {
      const found = rows.get(id);
      return found
        ? { maintenance: { ...found, status: "completed" }, outcome: "closed" }
        : undefined;
    }),
    deleteMaintenance: mock(async (id: string) => rows.delete(id)),
    addUpdate: mock(async (input: { maintenanceId: string }) => ({
      id: "u1",
      maintenanceId: input.maintenanceId,
      message: "m",
      visibility: "public",
      createdAt: new Date(),
      editedAt: null,
    })),
    listMaintenancePage: async ({
      scope,
      limit,
      offset,
    }: {
      scope: ReadScope;
      limit: number;
      offset: number;
    }) => {
      const ids = filterIdsByReadScope({ scope, ids: [...rows.keys()] });
      return {
        items: ids.slice(offset, offset + limit).map((id) => rows.get(id)!),
        total: ids.length,
      };
    },
    findExistingMaintenanceIds: async (ids: string[]) =>
      ids.filter((id) => rows.has(id)),
  } as unknown as Parameters<typeof createRouter>[0]["service"];
  const entityHandle = {
    mutate: async ({ apply }: { apply: () => Promise<unknown> }) => {
      await apply();
    },
    remove: async ({ apply }: { apply: () => Promise<unknown> }) => {
      await apply();
    },
  } as unknown as Parameters<typeof createRouter>[0]["entityHandle"];
  const router = createRouter({
    service,
    signalService: { broadcast: mock(async () => {}) } as never,
    catalogClient: { getSystem: mock(async () => undefined) } as never,
    notificationClient: { notifyFollowers: mock(async () => {}) } as never,
    authClient: { getUserById: async () => undefined, listPrivateObjectIds: async () => [] } as never,
    logger: createMockRpcContext().logger,
    cache: {
      invalidateForMutation: async () => {
        await linksChanged();
      },
      wrapList: async (_f: unknown, loader: () => Promise<string[]>) => loader(),
      wrapMaintenance: (_id: string, load: () => Promise<unknown>) => load(),
    } as unknown as Parameters<typeof createRouter>[0]["cache"],
    entityHandle,
  });
  return { router, rows, linksChanged };
}

function caller({
  world,
  userId,
  rules = [],
}: {
  world: World;
  userId: string;
  rules?: string[];
}) {
  const base = createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "maintenance" }),
    user: { type: "user", id: userId, accessRules: rules },
  });
  return { ...base, auth: fakeAuth(world) as unknown as RpcContext["auth"] };
}

function scenario() {
  const world = newWorld();
  world.teams.set("alice", ["team-a"]); // Responder on S1
  world.teams.set("vera", ["team-v"]); // Viewer on S1
  world.teams.set("erin", ["team-e"]); // Editor on S1 only
  world.teams.set("gina", []); // global reader, no team
  world.tuples.set(`${SYSTEM}:S1`, [
    team("team-a", "responder"),
    team("team-v", "viewer"),
    team("team-e", "editor"),
  ]);
  world.tuples.set(`${SYSTEM}:S2`, []);
  const ctx = build({ world });
  for (const [id, systems] of [
    ["m-s1", ["S1"]],
    ["m-s1-s2", ["S1", "S2"]],
    ["m-s2", ["S2"]],
  ] as const) {
    ctx.rows.set(id, maintenance({ id, systemIds: [...systems] }));
    world.links.set(id, [...systems]);
  }
  return { world, ...ctx };
}

const WINDOW = {
  startAt: new Date("2026-02-01T00:00:00Z"),
  endAt: new Date("2026-02-01T01:00:00Z"),
};

describe("a team Responder on a system works its maintenances", () => {
  it("closes a maintenance someone else scheduled", async () => {
    const { world, router } = scenario();
    const out = await call(router.closeMaintenance, { id: "m-s1" } as never, {
      context: caller({ world, userId: "alice" }),
    });
    expect(out.status).toBe("completed");
  });

  it("posts an update to it", async () => {
    const { world, router } = scenario();
    await call(
      router.addUpdate,
      { maintenanceId: "m-s1", message: "Started", visibility: "public" } as never,
      { context: caller({ world, userId: "alice" }) },
    );
  });

  it("cannot close a maintenance on a system it has no role on", async () => {
    const { world, router } = scenario();
    await expect(
      call(router.closeMaintenance, { id: "m-s2" } as never, {
        context: caller({ world, userId: "alice" }),
      }),
    ).rejects.toThrow();
  });

  it("cannot schedule, edit or delete (that is the Editor role)", async () => {
    const { world, router } = scenario();
    const context = caller({ world, userId: "alice" });
    await expect(
      call(
        router.createMaintenance,
        { title: "x", systemIds: ["S1"], ...WINDOW } as never,
        { context },
      ),
    ).rejects.toThrow();
    await expect(
      call(router.updateMaintenance, { id: "m-s1", title: "x" } as never, {
        context,
      }),
    ).rejects.toThrow();
    await expect(
      call(router.deleteMaintenance, { id: "m-s1" } as never, { context }),
    ).rejects.toThrow();
  });
});

describe("a team Editor schedules and edits on its system", () => {
  it("schedules a maintenance with no owning team and announces the link change", async () => {
    const { world, router, linksChanged } = scenario();
    const created = await call(
      router.createMaintenance,
      { title: "Patch", systemIds: ["S1"], ...WINDOW } as never,
      { context: caller({ world, userId: "erin" }) },
    );
    expect(created.systemIds).toEqual(["S1"]);
    expect(linksChanged).toHaveBeenCalled();
  });

  it("cannot schedule for a system it has no role on", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.createMaintenance,
        { title: "x", systemIds: ["S2"], ...WINDOW } as never,
        { context: caller({ world, userId: "erin" }) },
      ),
    ).rejects.toThrow();
  });

  it("edits a maintenance linked to S1 and S2 (any linked system)", async () => {
    const { world, router } = scenario();
    const out = await call(
      router.updateMaintenance,
      { id: "m-s1-s2", title: "renamed" } as never,
      { context: caller({ world, userId: "erin" }) },
    );
    expect(out.id).toBe("m-s1-s2");
  });

  it("cannot edit one linked only to S2", async () => {
    const { world, router } = scenario();
    await expect(
      call(router.updateMaintenance, { id: "m-s2", title: "x" } as never, {
        context: caller({ world, userId: "erin" }),
      }),
    ).rejects.toThrow();
  });

  it("deletes on its system and announces the link change", async () => {
    const { world, router, linksChanged } = scenario();
    const out = await call(router.deleteMaintenance, { id: "m-s1" } as never, {
      context: caller({ world, userId: "erin" }),
    });
    expect(out.success).toBe(true);
    expect(linksChanged).toHaveBeenCalled();
  });
});

describe("a team Viewer reads but does not change", () => {
  it("reads the maintenance", async () => {
    const { world, router } = scenario();
    const out = await call(router.getMaintenance, { id: "m-s1" }, {
      context: caller({ world, userId: "vera" }),
    });
    expect(out?.id).toBe("m-s1");
  });

  it("cannot close or post an update", async () => {
    const { world, router } = scenario();
    const context = caller({ world, userId: "vera" });
    await expect(
      call(router.closeMaintenance, { id: "m-s1" } as never, { context }),
    ).rejects.toThrow();
    await expect(
      call(
        router.addUpdate,
        { maintenanceId: "m-s1", message: "m", visibility: "public" } as never,
        { context },
      ),
    ).rejects.toThrow();
  });
});

describe("private systems hide their maintenances", () => {
  const readerRules = ["maintenance.maintenance.read", "catalog.system.read"];

  it("a global reader without a team role does not see a private system's maintenances", async () => {
    const { world, router } = scenario();
    world.tuples.set(`${SYSTEM}:S2`, [PRIVATE, team("team-p", "viewer")]);
    const context = caller({ world, userId: "gina", rules: readerRules });
    const list = await call(router.listMaintenances, {}, { context });
    expect(list.items.map((m) => m.id).toSorted()).toEqual(["m-s1", "m-s1-s2"]);
    await expect(
      call(router.getMaintenance, { id: "m-s2" }, { context }),
    ).rejects.toThrow(/Access denied/);
    const refs = await call(
      router.resolveMaintenanceRefs,
      { ids: ["m-s2", "m-s1"] },
      { context },
    );
    expect(refs.maintenances).toEqual([{ id: "m-s1" }]);
  });

  it("the private system's team still reads them through the inherited role", async () => {
    const { world, router } = scenario();
    world.tuples.set(`${SYSTEM}:S2`, [PRIVATE, team("team-p", "viewer")]);
    world.teams.set("pat", ["team-p"]);
    const list = await call(router.listMaintenances, {}, {
      context: caller({ world, userId: "pat" }),
    });
    expect(list.items.map((m) => m.id).toSorted()).toEqual(["m-s1-s2", "m-s2"]);
  });

  it("a maintenance also attached to a public system stays visible to global readers", async () => {
    const { world, router } = scenario();
    world.tuples.set(`${SYSTEM}:S2`, [PRIVATE]);
    const out = await call(router.getMaintenance, { id: "m-s1-s2" }, {
      context: caller({ world, userId: "gina", rules: readerRules }),
    });
    expect(out?.id).toBe("m-s1-s2");
  });
});
