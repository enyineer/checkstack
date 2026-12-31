/**
 * The last administrator can neither be deleted nor lose the Admin role, even
 * when two administrators remove each other at the same moment, against REAL
 * Postgres and the real request handlers.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { call } from "@orpc/server";
import { eq } from "drizzle-orm";
import type { ConfigService } from "@checkstack/backend-api";
import {
  createMockRpcContext,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createAuthRouter } from "./router";
import { RoleMembershipStore } from "./role-membership-store";
import type { AuthCache } from "./auth-cache";
import { ADMIN_ROLE_ID } from "./role-ids";
import * as schema from "./schema";
import { fixtureRegistry } from "./test-strategies";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const VIEWER = "viewer";

const noConfig = {
  get: async () => {},
  getRedacted: async () => ({}),
  set: async () => {},
  delete: async () => {},
  list: async () => [],
} as unknown as ConfigService;

const noCache = {
  invalidateUserRoles: async () => {},
} as unknown as AuthCache;

describe.skipIf(!isIntegrationEnabled())("the last administrator", () => {
  let testDb: TestDb<typeof schema>;
  let router: ReturnType<typeof createAuthRouter>;

  const requestOf = (userId: string) => ({
    context: createMockRpcContext({
      user: { type: "user", id: userId, accessRules: ["*"], roles: [ADMIN_ROLE_ID] },
    }),
  });

  const administrators = async () => {
    const rows = await testDb.db
      .select({ userId: schema.userRole.userId })
      .from(schema.userRole)
      .where(eq(schema.userRole.roleId, ADMIN_ROLE_ID));
    return rows.map((row) => row.userId).toSorted();
  };

  const addAdministrator = async (id: string) => {
    const now = new Date();
    await testDb.db.insert(schema.user).values({
      id,
      email: `${id}@example.com`,
      name: id,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await testDb.db.insert(schema.userRole).values({ userId: id, roleId: ADMIN_ROLE_ID });
  };

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    router = createAuthRouter(
      testDb.db,
      fixtureRegistry({ strategies: [], ownerOf: {} }),
      async () => {},
      noConfig,
      { getAccessRules: () => [] },
      () => undefined,
    );
  });
  afterAll(() => testDb.dispose());

  beforeEach(async () => {
    await testDb.db.delete(schema.userRole);
    await testDb.db.delete(schema.user);
    await testDb.db
      .insert(schema.role)
      .values([
        { id: ADMIN_ROLE_ID, name: "Admin", isSystem: true, basePreset: "none" },
        { id: VIEWER, name: "Viewer", isSystem: true, basePreset: "none" },
      ])
      .onConflictDoNothing();
    await addAdministrator("alex");
    await addAdministrator("sam");
  });

  // Repeated: a missing lock loses the race only some of the time.
  const ROUNDS = 15;

  it("two administrators who delete each other at once: one stays", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const results = await Promise.allSettled([
        call(router.deleteUser, { id: "sam" }, requestOf("alex")),
        call(router.deleteUser, { id: "alex" }, requestOf("sam")),
      ]);
      expect(results.map((result) => result.status).toSorted()).toEqual([
        "fulfilled",
        "rejected",
      ]);
      const left = await administrators();
      expect(left).toHaveLength(1);
      await addAdministrator(left[0] === "alex" ? "sam" : "alex");
    }
  });

  it("deleting one and demoting the other at once: one stays", async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const results = await Promise.allSettled([
        call(router.deleteUser, { id: "sam" }, requestOf("alex")),
        call(router.updateUserRoles, { userId: "alex", roles: [VIEWER] }, requestOf("sam")),
      ]);
      expect(results.map((result) => result.status).toSorted()).toEqual([
        "fulfilled",
        "rejected",
      ]);
      expect(await administrators()).toHaveLength(1);
      await testDb.db.delete(schema.userRole);
      await testDb.db.delete(schema.user);
      await addAdministrator("alex");
      await addAdministrator("sam");
    }
  });

  it("a refused deletion leaves the account and its role untouched", async () => {
    await call(router.deleteUser, { id: "sam" }, requestOf("alex"));
    await expect(
      call(router.deleteUser, { id: "alex" }, requestOf("nobody")),
    ).rejects.toThrow("last administrator");
    expect(await administrators()).toEqual(["alex"]);
    expect(await testDb.db.select().from(schema.user)).toHaveLength(1);
  });

  it("a directory that no longer lists the last administrator does not demote them", async () => {
    const store = new RoleMembershipStore(testDb.db, noCache);
    const demote = (userId: string) =>
      store.syncUserRoles({ userId, addRoleIds: [], removeRoleIds: [ADMIN_ROLE_ID] });
    expect(await demote("sam")).toBe(true);
    expect(await demote("alex")).toBe(false);
    expect(await administrators()).toEqual(["alex"]);
  });
});
