import { describe, expect, it, mock } from "bun:test";
import { call } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  evaluateAccess,
  filterIdsByReadScope,
  type ObjectAccessAction,
  type ObjectTuple,
  type ReadScope, testPluginMetadata } from "@checkstack/common";
import { createRouter } from "./router";

/**
 * Team access inheritance for incidents, end to end through the REAL router and
 * the platform `autoAuthMiddleware`. The auth service is a fake whose verdicts
 * come from the SAME pure `evaluateAccess` the auth backend runs, over an
 * in-memory world of relation tuples and incident -> system links. So these
 * tests pin the contract the incident procedures declare (rule levels,
 * `instanceAccess` modes) against the shared decision engine, with no database.
 *
 * Edge under test: incident.incident -> catalog.system, `operational`
 * (read/operate: ANY linked system; manage: ANY linked system too, the
 * configuration "all" rule is for the other child kinds).
 */

const SYSTEM = "catalog.system";
const INCIDENT = "incident.incident";

interface World {
  /** Tuples keyed `<type>:<id>`. */
  tuples: Map<string, ObjectTuple[]>;
  /** incident id -> the systems it is attached to. */
  links: Map<string, string[]>;
  /** user id -> team ids. */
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

function setTuples({
  world,
  type,
  id,
  tuples,
}: {
  world: World;
  type: string;
  id: string;
  tuples: ObjectTuple[];
}) {
  world.tuples.set(`${type}:${id}`, tuples);
}

/** The decision exactly as `RelationTupleStore.decide` makes it. */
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
  const userTeamIds = world.teams.get(userId) ?? [];
  const parents = type === INCIDENT ? (world.links.get(id) ?? []) : [];
  return evaluateAccess({
    tuples: world.tuples.get(`${type}:${id}`) ?? [],
    userTeamIds,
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

function fakeAuth(world: World) {
  const base = createMockRpcContext().auth;
  return {
    ...base,
    getAnonymousAccessRules: () => Promise.resolve([] as string[]),
    check: ({
      userId,
      objectType,
      objectId,
      action,
      hasGlobalAccess,
    }: {
      userId: string;
      objectType: string;
      objectId: string;
      action: ObjectAccessAction;
      hasGlobalAccess: boolean;
    }) =>
      Promise.resolve({
        hasAccess: decide({
          world,
          userId,
          type: objectType,
          id: objectId,
          action,
          hasGlobalAccess,
        }),
      }),
    listAccessibleObjectIds: ({
      userId,
      objectType,
      objectIds,
      action,
      hasGlobalAccess,
    }: {
      userId: string;
      objectType: string;
      objectIds: string[];
      action: ObjectAccessAction;
      hasGlobalAccess: boolean;
    }) =>
      Promise.resolve(
        objectIds.filter((id) =>
          decide({
            world,
            userId,
            type: objectType,
            id,
            action,
            hasGlobalAccess,
          }),
        ),
      ),
    // The caller's read scope, exactly as `RelationTupleStore.resolveReadScope`
    // shapes it: a global-rule holder sees everything except the objects the
    // decision engine hides from them (team-private, no role); anyone else sees
    // exactly the objects their team roles reach.
    resolveReadScope: ({
      userId,
      objectType,
      action,
      hasGlobalAccess,
    }: {
      userId: string;
      objectType: string;
      action: ObjectAccessAction;
      hasGlobalAccess: boolean;
    }) => {
      const known = new Set<string>();
      for (const key of world.tuples.keys()) {
        const [type, id] = key.split(":");
        if (type === objectType && id) known.add(id);
      }
      if (objectType === INCIDENT) for (const id of world.links.keys()) known.add(id);
      const visible = [...known].filter((id) =>
        decide({ world, userId, type: objectType, id, action, hasGlobalAccess }),
      );
      return Promise.resolve(
        hasGlobalAccess
          ? {
              kind: "all" as const,
              except: [...known].filter((id) => !visible.includes(id)),
            }
          : { kind: "ids" as const, ids: visible },
      );
    },
    // Any team role satisfying the action on the type's objects, or (for the
    // inheriting incident type) on any system.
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
      const types = objectType === INCIDENT ? [INCIDENT, SYSTEM] : [objectType];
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
    // Mirrors `authorizeCreate` for an inheriting child type: a parent-gated
    // create needs no owning team.
    authorizeCreate: ({
      requestedTeamId,
      hasGlobalManage,
      alreadyAuthorized,
    }: {
      requestedTeamId?: string;
      hasGlobalManage: boolean;
      alreadyAuthorized: boolean;
    }) => {
      if (hasGlobalManage || alreadyAuthorized) {
        return Promise.resolve({
          ownerTeamId: requestedTeamId ?? null,
          isPrivate: false,
        });
      }
      return Promise.reject(new Error("FORBIDDEN"));
    },
    setOwner: mock(() => Promise.resolve()),
  };
}

function incident({
  id,
  status = "investigating",
  systemIds,
}: {
  id: string;
  status?: string;
  systemIds: string[];
}) {
  return {
    id,
    number: 1,
    reference: "INC-1",
    title: `Incident ${id}`,
    status,
    severity: "major",
    suppressNotifications: false,
    healthOverride: null,
    systemIds,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    updates: [],
    links: [],
  };
}

function build({ world }: { world: World }) {
  const incidents = new Map<string, ReturnType<typeof incident>>();
  const linksChanged = mock(async () => {});
  const service = {
    createIncident: mock(
      async (input: { systemIds: string[] }, _u: unknown, id: string) => {
        const created = incident({ id, systemIds: input.systemIds });
        incidents.set(id, created);
        world.links.set(id, input.systemIds);
        return created;
      },
    ),
    getIncident: mock(async (id: string) => incidents.get(id)),
    updateIncident: mock(async (input: { id: string }) => incidents.get(input.id)),
    resolveIncident: mock(async (id: string) => {
      const found = incidents.get(id);
      return found
        ? { incident: { ...found, status: "resolved" }, resolved: true }
        : undefined;
    }),
    addUpdate: mock(async () => ({
      id: "u1",
      incidentId: "x",
      message: "m",
      visibility: "public",
      createdAt: new Date(),
    })),
    listIncidentPage: async ({
      scope,
      limit,
      offset,
    }: {
      scope: ReadScope;
      limit: number;
      offset: number;
    }) => {
      const ids = filterIdsByReadScope({ scope, ids: [...incidents.keys()] });
      return {
        items: ids.slice(offset, offset + limit).map((id) => incidents.get(id)!),
        total: ids.length,
      };
    },
    findExistingIncidentIds: async (ids: string[]) =>
      ids.filter((id) => incidents.has(id)),
    findIncidentIdByNumber: async () => undefined,
    listSystemIdsByIncident: async (ids: string[]) =>
      new Map(ids.filter((i) => world.links.has(i)).map((i) => [i, world.links.get(i)!])),
  } as unknown as Parameters<typeof createRouter>[0]["service"];
  const router = createRouter({
    service,
    signalService: { broadcast: mock(async () => {}) } as never,
    eventBus: { emit: mock(async () => {}) } as never,
    catalogClient: { getSystem: mock(async () => undefined) } as never,
    notificationClient: { notifyFollowers: mock(async () => {}) } as never,
    authClient: { getUserById: async () => undefined, listPrivateObjectIds: async () => [] } as never,
    logger: createMockRpcContext().logger,
    cache: {
      invalidateForMutation: async () => {
        await linksChanged();
      },
      wrapList: async (_f: unknown, loader: () => Promise<string[]>) => loader(),
      wrapIncident: (_id: string, load: () => Promise<unknown>) => load(),
    } as unknown as Parameters<typeof createRouter>[0]["cache"],
  });
  return { router, incidents, linksChanged };
}

/** A caller with only the given global rules (none = a team-only member). */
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
    pluginMetadata: testPluginMetadata({ pluginId: "incident" }),
    user: { type: "user", id: userId, accessRules: rules },
  });
  return { ...base, auth: fakeAuth(world) as unknown as RpcContext["auth"] };
}

/** Two teams, one system each, plus a mixed incident. */
function scenario() {
  const world = newWorld();
  world.teams.set("alice", ["team-a"]); // Responder on S1
  world.teams.set("vera", ["team-v"]); // Viewer on S1
  world.teams.set("erin", ["team-e"]); // Editor on S1 only
  world.teams.set("gina", []); // global reader, no team
  setTuples({ world, type: SYSTEM, id: "S1", tuples: [team("team-a", "responder"), team("team-v", "viewer"), team("team-e", "editor")] });
  setTuples({ world, type: SYSTEM, id: "S2", tuples: [] });
  const ctx = build({ world });
  for (const [id, systems] of [
    ["inc-s1", ["S1"]],
    ["inc-s1-s2", ["S1", "S2"]],
    ["inc-s2", ["S2"]],
  ] as const) {
    ctx.incidents.set(id, incident({ id, systemIds: [...systems] }));
    world.links.set(id, [...systems]);
  }
  return { world, ...ctx };
}

describe("a team Responder on a system works its incidents without an incident grant", () => {
  it("creates an incident for the system (no owning team needed)", async () => {
    const { world, router, linksChanged } = scenario();
    const created = await call(
      router.createIncident,
      { title: "DB down", systemIds: ["S1"], severity: "major" } as never,
      { context: caller({ world, userId: "alice" }) },
    );
    expect(created.systemIds).toEqual(["S1"]);
    // The link change is announced so the privacy cache is dropped.
    expect(linksChanged).toHaveBeenCalled();
  });

  it("cannot create one for a system the team has no role on", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.createIncident,
        { title: "x", systemIds: ["S2"], severity: "major" } as never,
        { context: caller({ world, userId: "alice" }) },
      ),
    ).rejects.toThrow();
  });

  it("resolves an incident someone else created", async () => {
    const { world, router } = scenario();
    const out = await call(
      router.resolveIncident,
      { id: "inc-s1" } as never,
      { context: caller({ world, userId: "alice" }) },
    );
    expect(out.status).toBe("resolved");
  });

  it("posts an update to an incident someone else created", async () => {
    const { world, router } = scenario();
    await call(
      router.addUpdate,
      { incidentId: "inc-s1", message: "Investigating", visibility: "public" } as never,
      { context: caller({ world, userId: "alice" }) },
    );
  });

  it("cannot edit the incident itself (that is the Editor role)", async () => {
    const { world, router } = scenario();
    await expect(
      call(
        router.updateIncident,
        { id: "inc-s1", title: "renamed" } as never,
        { context: caller({ world, userId: "alice" }) },
      ),
    ).rejects.toThrow();
  });

  it("cannot resolve an incident on a system it has no role on", async () => {
    const { world, router } = scenario();
    await expect(
      call(router.resolveIncident, { id: "inc-s2" } as never, {
        context: caller({ world, userId: "alice" }),
      }),
    ).rejects.toThrow();
  });
});

describe("a team Viewer reads but does not change", () => {
  it("reads the incident", async () => {
    const { world, router } = scenario();
    const out = await call(router.getIncident, { id: "inc-s1" }, {
      context: caller({ world, userId: "vera" }),
    });
    expect(out?.id).toBe("inc-s1");
  });

  it("cannot update, resolve or post an update", async () => {
    const { world, router } = scenario();
    const context = caller({ world, userId: "vera" });
    await expect(
      call(router.updateIncident, { id: "inc-s1", title: "x" } as never, { context }),
    ).rejects.toThrow();
    await expect(
      call(router.resolveIncident, { id: "inc-s1" } as never, { context }),
    ).rejects.toThrow();
    await expect(
      call(
        router.addUpdate,
        { incidentId: "inc-s1", message: "m", visibility: "public" } as never,
        { context },
      ),
    ).rejects.toThrow();
  });
});

describe("operational incidents need a role on ANY linked system", () => {
  it("an Editor on S1 only updates an incident linked to S1 and S2", async () => {
    const { world, router } = scenario();
    const out = await call(
      router.updateIncident,
      { id: "inc-s1-s2", title: "renamed" } as never,
      { context: caller({ world, userId: "erin" }) },
    );
    expect(out.id).toBe("inc-s1-s2");
  });

  it("an Editor on S1 cannot update an incident linked only to S2", async () => {
    const { world, router } = scenario();
    await expect(
      call(router.updateIncident, { id: "inc-s2", title: "x" } as never, {
        context: caller({ world, userId: "erin" }),
      }),
    ).rejects.toThrow();
  });
});

describe("private systems hide their incidents", () => {
  it("a global reader without a team role does not see incidents of a private system", async () => {
    const { world, router } = scenario();
    setTuples({
      world,
      type: SYSTEM,
      id: "S2",
      tuples: [PRIVATE, team("team-p", "viewer")],
    });
    const context = caller({
      world,
      userId: "gina",
      rules: ["incident.incident.read", "catalog.system.read"],
    });
    const list = await call(router.listIncidents, {}, { context });
    // inc-s2 hangs only off the private S2; the others stay visible.
    expect(list.items.map((i) => i.id).toSorted()).toEqual(["inc-s1", "inc-s1-s2"]);
    // The platform `idParam` gate refuses a private incident outright.
    await expect(
      call(router.getIncident, { id: "inc-s2" }, { context }),
    ).rejects.toThrow(/Access denied/);
    const refs = await call(
      router.resolveIncidentRefs,
      { ids: ["inc-s2", "inc-s1"] },
      { context },
    );
    expect(refs.incidents).toEqual([{ id: "inc-s1" }]);
  });

  it("the private system's team still reads them through the inherited role", async () => {
    const { world, router } = scenario();
    setTuples({
      world,
      type: SYSTEM,
      id: "S2",
      tuples: [PRIVATE, team("team-p", "viewer")],
    });
    world.teams.set("pat", ["team-p"]);
    const list = await call(router.listIncidents, {}, {
      context: caller({ world, userId: "pat" }),
    });
    expect(list.items.map((i) => i.id).toSorted()).toEqual(["inc-s1-s2", "inc-s2"]);
  });

  it("an incident also attached to a public system stays visible to global readers", async () => {
    const { world, router } = scenario();
    setTuples({ world, type: SYSTEM, id: "S2", tuples: [PRIVATE] });
    const out = await call(router.getIncident, { id: "inc-s1-s2" }, {
      context: caller({
        world,
        userId: "gina",
        rules: ["incident.incident.read", "catalog.system.read"],
      }),
    });
    expect(out?.id).toBe("inc-s1-s2");
  });
});
