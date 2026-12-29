/**
 * A private object never becomes public, and never becomes unreachable, because
 * something ELSE went away: the system it is attached to, or a team. Against
 * REAL Postgres, the real store and the real request handlers.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { call } from "@orpc/server";
import type { ConfigService } from "@checkstack/backend-api";
import { ResourceResolverRegistry } from "@checkstack/backend-api/host";
import {
  defineResource,
  type InheritanceKind,
  type ObjectAccessAction,
  type ResourceType,
} from "@checkstack/common";
import {
  createMockRpcContext,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { RelationTupleStore } from "./relation-tuple-store";
import { createAuthRouter } from "./router";
import * as schema from "./schema";
import { fixtureRegistry } from "./test-strategies";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const resource = ({ pluginId, id }: { pluginId: string; id: string }) =>
  defineResource({
    plugin: { pluginId },
    id,
    label: "Thing",
    labelPlural: "Things",
    levels: { read: { description: "read" }, manage: { description: "manage" } },
  }).type;
const SYSTEM = resource({ pluginId: "catalog", id: "system" });
const INCIDENT = resource({ pluginId: "incident", id: "incident" });
const CHECK = resource({ pluginId: "healthcheck", id: "healthcheck" });

/** child id -> linked systems, per child type. Mutated by the tests. */
let links: Record<string, Record<string, string[]>>;
/** Ids each type's plugin still knows. */
let existing: Set<string>;
const noConfig = {
  get: async () => undefined,
  set: async () => {},
} as unknown as ConfigService;

/** A connected app's token that was granted only these rules. */
const connection = (grantedRules: string[]) => ({
  context: createMockRpcContext({
    user: {
      type: "user",
      id: "sam",
      accessRules: [],
      credential: {
        kind: "oauth-token",
        scopes: grantedRules,
        grantedRules,
        maxEffect: "read",
      },
    },
  }),
});

describe.skipIf(!isIntegrationEnabled())("private objects (shared Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let store: RelationTupleStore;
  let router: ReturnType<typeof createAuthRouter>;
  let registry: ResourceResolverRegistry;

  const service = () => ({
    context: createMockRpcContext({ user: { type: "service", pluginId: "catalog" } }),
  });
  const admin = () => ({
    context: createMockRpcContext({
      user: { type: "user", id: "admin", accessRules: ["*"] },
    }),
  });

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    registry = new ResourceResolverRegistry();
    const child = ({ type, kind }: { type: ResourceType; kind: InheritanceKind }) => {
      const owner = { pluginId: type.split(".")[0]! };
      registry.inheritance.register({
        owner,
        edge: {
          childType: type,
          parentType: SYSTEM,
          kind,
          parentsOf: async ({ childIds }) =>
            new Map(childIds.map((id) => [id, links[type]?.[id] ?? []])),
          childrenOf: async ({ parentIds }) =>
            new Map(
              parentIds.map((parent) => [
                parent,
                Object.entries(links[type] ?? {})
                  .filter(([, parents]) => parents.includes(parent))
                  .map(([id]) => id),
              ]),
            ),
        },
      });
    };
    child({ type: INCIDENT, kind: "operational" });
    child({ type: CHECK, kind: "configuration" });
    for (const resourceType of [SYSTEM, INCIDENT, CHECK]) {
      registry.register({
        resourceType,
        owner: { pluginId: resourceType.split(".")[0]! },
        resolver: {
          resolve: async ({ ids }) =>
            new Map(
              ids
                .filter((id) => existing.has(id))
                .map((id) => [id, { id, name: `Name of ${id}` }]),
            ),
          search: async () => ({ items: [] }),
        },
      });
    }
    store = new RelationTupleStore(testDb.db, registry.inheritance);
    router = createAuthRouter(
      testDb.db,
      fixtureRegistry({ strategies: [], ownerOf: {} }),
      async () => {},
      noConfig,
      { getAccessRules: () => [] },
      () => undefined,
      undefined,
      registry,
    );
  });
  afterAll(() => testDb?.dispose());

  beforeEach(async () => {
    await testDb.db.delete(schema.relationTuple);
    await testDb.db.delete(schema.team);
    await testDb.db.insert(schema.team).values(
      ["sec", "ops", "dev"].map((id) => ({
        id,
        name: id,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    );
    links = {};
    existing = new Set(["S1", "S2", "inc", "chk"]);
  });

  const grant = (
    objectType: string,
    objectId: string,
    teamId: string,
    relation: "viewer" | "responder" | "editor" | "owner",
  ) => store.setTeamRelation({ objectType, objectId, teamId, relation });
  const makePrivate = (objectType: string, objectId: string) =>
    store.setObjectPublic({ objectType, objectId, isPublic: false });
  const can = (
    objectType: string,
    objectId: string,
    { team, action = "read" }: { team?: string; action?: ObjectAccessAction } = {},
  ) =>
    store.check({
      objectType,
      objectId,
      userTeamIds: team ? [team] : [],
      action,
      hasGlobalAccess: team === undefined,
    });
  const rolesOf = async (objectType: string, objectId: string) =>
    Object.fromEntries(
      (await store.listObjectRelations({ objectType, objectId })).teams.map((t) => [
        t.teamId,
        t.relation,
      ]),
    );
  /** What catalog does: protect, delete, release the tuples, drop the links. */
  const deleteSystem = async (id: string) => {
    await call(router.keepChildrenPrivate, { objectType: SYSTEM, objectId: id }, service());
    await call(router.deleteObjectRelations, { objectType: SYSTEM, objectId: id }, service());
    for (const byChild of Object.values(links)) {
      for (const [child, parents] of Object.entries(byChild)) {
        byChild[child] = parents.filter((parent) => parent !== id);
      }
    }
  };

  describe("when the system they are attached to is deleted", () => {
    it("stay hidden from global readers and reachable for the system's teams", async () => {
      links = { [INCIDENT]: { inc: ["S1"] }, [CHECK]: { chk: ["S1"] } };
      await makePrivate(SYSTEM, "S1");
      await grant(SYSTEM, "S1", "sec", "owner");
      await grant(SYSTEM, "S1", "ops", "responder");
      await deleteSystem("S1");

      for (const [type, id] of [[INCIDENT, "inc"], [CHECK, "chk"]] as const) {
        expect(await can(type, id)).toBe(false);
        expect(await store.listPrivateObjectIds({ objectType: type })).toEqual([id]);
        expect(await rolesOf(type, id)).toEqual({ sec: "owner", ops: "responder" });
      }
      expect(await can(INCIDENT, "inc", { team: "dev" })).toBe(false);
    });

    it("stay private when their systems are deleted one after the other", async () => {
      links = { [INCIDENT]: { inc: ["S1", "S2"] } };
      for (const id of ["S1", "S2"]) await makePrivate(SYSTEM, id);
      await grant(SYSTEM, "S1", "sec", "owner");
      await grant(SYSTEM, "S2", "ops", "owner");
      await deleteSystem("S1");
      await deleteSystem("S2");
      expect(await can(INCIDENT, "inc")).toBe(false);
      // One owner per object; the other team keeps managing.
      expect(await rolesOf(INCIDENT, "inc")).toEqual({ sec: "owner", ops: "editor" });
    });

    it("gives no team more than it reached through its systems", async () => {
      // A configuration object needs the role on EVERY linked system.
      links = { [CHECK]: { chk: ["S1", "S2"] } };
      for (const id of ["S1", "S2"]) await makePrivate(SYSTEM, id);
      await grant(SYSTEM, "S1", "sec", "owner");
      await grant(SYSTEM, "S1", "ops", "editor");
      await grant(SYSTEM, "S2", "ops", "responder");
      const before = async (team: string) =>
        Promise.all(
          (["read", "operate", "manage", "share"] as const).map((action) =>
            can(CHECK, "chk", { team, action }),
          ),
        );
      const expected = { sec: await before("sec"), ops: await before("ops") };
      await call(router.keepChildrenPrivate, { objectType: SYSTEM, objectId: "S1" }, service());
      expect(await rolesOf(CHECK, "chk")).toEqual({ sec: "viewer", ops: "responder" });
      expect({ sec: await before("sec"), ops: await before("ops") }).toEqual(expected);
    });

    it("never lowers a role and never adds a second owner", async () => {
      links = { [INCIDENT]: { inc: ["S1"] } };
      await makePrivate(SYSTEM, "S1");
      await grant(SYSTEM, "S1", "sec", "owner");
      await grant(SYSTEM, "S1", "ops", "viewer");
      await grant(INCIDENT, "inc", "dev", "owner");
      await grant(INCIDENT, "inc", "ops", "editor");
      for (let round = 0; round < 2; round += 1) {
        await call(router.keepChildrenPrivate, { objectType: SYSTEM, objectId: "S1" }, service());
        expect(await rolesOf(INCIDENT, "inc")).toEqual({
          dev: "owner",
          ops: "editor",
          sec: "editor",
        });
      }
    });

    it("keeps an object with its own privacy reachable for the system's team", async () => {
      links = { [INCIDENT]: { inc: ["S1"] } };
      await makePrivate(INCIDENT, "inc");
      await grant(SYSTEM, "S1", "sec", "editor");
      await deleteSystem("S1");
      expect(await can(INCIDENT, "inc", { team: "sec", action: "manage" })).toBe(true);
    });

    it("leaves things that were not private alone", async () => {
      links = { [INCIDENT]: { inc: ["S1", "S2"] } };
      await makePrivate(SYSTEM, "S1");
      await grant(SYSTEM, "S1", "sec", "owner");
      await deleteSystem("S1");
      expect(await can(INCIDENT, "inc")).toBe(true);
      expect(await rolesOf(INCIDENT, "inc")).toEqual({});
    });
  });

  describe("when an edit detaches them from their last system", () => {
    /** What an owning plugin does: announce the links it will have, then write. */
    const relink = async (type: string, id: string, parentIds: string[]) => {
      await registry.inheritance.beforeLinksChange({
        childType: type,
        childId: id,
        parentIds,
      });
      links[type]![id] = parentIds;
    };

    it("stay private, and every team keeps what it reached through the systems", async () => {
      links = { [CHECK]: { chk: ["S1"] } };
      await makePrivate(SYSTEM, "S1");
      await grant(SYSTEM, "S1", "sec", "owner");
      await grant(SYSTEM, "S1", "ops", "viewer");
      await relink(CHECK, "chk", []);
      expect(await can(CHECK, "chk")).toBe(false);
      expect(await store.listPrivateObjectIds({ objectType: CHECK })).toEqual(["chk"]);
      expect(await rolesOf(CHECK, "chk")).toEqual({ sec: "owner", ops: "viewer" });
      expect(await can(CHECK, "chk", { team: "dev" })).toBe(false);
    });

    it("with several private systems at once, no team gets more than before", async () => {
      links = { [CHECK]: { chk: ["S1", "S2"] } };
      for (const id of ["S1", "S2"]) await makePrivate(SYSTEM, id);
      await grant(SYSTEM, "S1", "sec", "owner");
      await grant(SYSTEM, "S1", "ops", "editor");
      await grant(SYSTEM, "S2", "ops", "responder");
      await relink(CHECK, "chk", []);
      expect(await can(CHECK, "chk")).toBe(false);
      expect(await rolesOf(CHECK, "chk")).toEqual({ sec: "viewer", ops: "responder" });
    });

    it("stay reachable when only their own marker makes them private", async () => {
      links = { [CHECK]: { chk: ["S1"] } };
      await makePrivate(CHECK, "chk");
      await grant(SYSTEM, "S1", "sec", "editor");
      await relink(CHECK, "chk", []);
      expect(await can(CHECK, "chk", { team: "sec", action: "manage" })).toBe(true);
    });

    it("get nothing of their own while a system is left, or when they were not private", async () => {
      links = { [CHECK]: { chk: ["S1", "S2"] }, [INCIDENT]: { inc: ["S2"] } };
      await makePrivate(SYSTEM, "S1");
      await grant(SYSTEM, "S1", "sec", "owner");
      await grant(SYSTEM, "S2", "ops", "owner");
      await relink(CHECK, "chk", ["S1"]);
      expect(await rolesOf(CHECK, "chk")).toEqual({});
      await relink(INCIDENT, "inc", []);
      expect(await can(INCIDENT, "inc")).toBe(true);
      expect(await rolesOf(INCIDENT, "inc")).toEqual({});
    });
  });

  it("a connected app sees through a team role only what it was granted", async () => {
    await testDb.db
      .insert(schema.user)
      .values({
        id: "sam",
        name: "sam",
        email: "sam@example.com",
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoNothing();
    await testDb.db.insert(schema.userTeam).values({ userId: "sam", teamId: "sec" });
    await grant(SYSTEM, "S1", "sec", "owner");
    const ask = async (grantedRules: string[]) => {
      const as = connection(grantedRules);
      const { accessibleIds } = await call(
        router.listMyAccessibleResources,
        { objectType: SYSTEM, resourceIds: ["S1"], action: "read" },
        as,
      );
      const { names } = await call(
        router.resolveResourceNames,
        { resourceType: SYSTEM, resourceIds: ["S1"] },
        as,
      );
      const { selected } = await call(
        router.pickResources,
        { resourceType: SYSTEM, action: "read", query: "", selectedIds: ["S1"] },
        as,
      );
      const { allowed } = await call(
        router.canManageObjectAccess,
        { objectType: SYSTEM, objectId: "S1" },
        as,
      );
      return { accessibleIds, names, readable: selected[0]?.name ?? null, allowed };
    };
    expect(await ask(["incident.incident.read"])).toEqual({
      accessibleIds: [],
      names: {},
      readable: null,
      allowed: false,
    });
    expect(await ask([`${SYSTEM}.read`])).toEqual({
      accessibleIds: ["S1"],
      names: { S1: "Name of S1" },
      readable: "Name of S1",
      allowed: false,
    });
    expect(await ask([`${SYSTEM}.manage`])).toMatchObject({ allowed: true });
  });

  describe("when their last team would go", () => {
    const deleteTeam = (id: string) => call(router.deleteTeam, { id }, admin());

    it("refuses to delete the team and names them", async () => {
      await makePrivate(SYSTEM, "S1");
      await grant(SYSTEM, "S1", "sec", "owner");
      await expect(deleteTeam("sec")).rejects.toMatchObject({
        code: "CONFLICT",
        data: {
          total: 1,
          objects: [{ objectType: SYSTEM, objectId: "S1", name: "Name of S1" }],
        },
      });
      expect(await rolesOf(SYSTEM, "S1")).toEqual({ sec: "owner" });
    });

    it("deletes the team once another one has access or the privacy ended", async () => {
      await makePrivate(SYSTEM, "S1");
      await grant(SYSTEM, "S1", "sec", "owner");
      await grant(SYSTEM, "S1", "ops", "viewer");
      await deleteTeam("sec");
      expect(await rolesOf(SYSTEM, "S1")).toEqual({ ops: "viewer" });
      await store.setObjectPublic({ objectType: SYSTEM, objectId: "S1", isPublic: true });
      await deleteTeam("ops");
      expect(await rolesOf(SYSTEM, "S1")).toEqual({});
    });

    it("counts teams that reach the object through its system", async () => {
      links = { [INCIDENT]: { inc: ["S1"] } };
      await makePrivate(INCIDENT, "inc");
      await grant(SYSTEM, "S1", "sec", "editor");
      await expect(deleteTeam("sec")).rejects.toMatchObject({ code: "CONFLICT" });
      await grant(SYSTEM, "S1", "ops", "viewer");
      await deleteTeam("sec");
    });

    it("ignores objects that no longer exist", async () => {
      await makePrivate(SYSTEM, "gone");
      await grant(SYSTEM, "gone", "sec", "owner");
      await deleteTeam("sec");
    });

    it("refuses to remove the team from the object itself", async () => {
      const remove = (objectType: string, objectId: string) =>
        call(router.removeRelation, { objectType, objectId, teamId: "sec" }, admin());
      await makePrivate(SYSTEM, "S1");
      await grant(SYSTEM, "S1", "sec", "owner");
      await expect(remove(SYSTEM, "S1")).rejects.toMatchObject({ code: "CONFLICT" });
      // Still reached through the system: the direct role may go.
      links = { [INCIDENT]: { inc: ["S1"] } };
      await makePrivate(INCIDENT, "inc");
      await grant(INCIDENT, "inc", "sec", "editor");
      await remove(INCIDENT, "inc");
      for (const [objectType, objectId] of [[SYSTEM, "S1"], [INCIDENT, "inc"]] as const) {
        await store.setObjectPublic({ objectType, objectId, isPublic: true });
      }
      await remove(SYSTEM, "S1");
      expect(await rolesOf(SYSTEM, "S1")).toEqual({});
    });

    it("refuses when only something attached to the object would be lost", async () => {
      links = { [INCIDENT]: { inc: ["S1"] } };
      await makePrivate(INCIDENT, "inc");
      await grant(SYSTEM, "S1", "sec", "editor");
      await expect(
        call(router.removeRelation, { objectType: SYSTEM, objectId: "S1", teamId: "sec" }, admin()),
      ).rejects.toMatchObject({
        code: "CONFLICT",
        data: { objects: [{ objectType: INCIDENT, objectId: "inc", name: "Name of inc" }] },
      });
    });
  });
});
