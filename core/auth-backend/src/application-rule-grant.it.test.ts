/**
 * The grant a one-time upgrade gives service accounts, against a REAL Postgres:
 * its keys and foreign keys decide whether it can be repeated.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { RoleMembershipStore } from "./role-membership-store";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

let testDb: TestDb<typeof schema>;

describe.skipIf(!isIntegrationEnabled())("granting rules to service accounts", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.db
      .insert(schema.user)
      .values({ id: "u", name: "U", email: "u@example.com", emailVerified: true, createdAt: new Date(), updatedAt: new Date() });
    await testDb.db
      .insert(schema.application)
      .values({ id: "app", name: "App", secretHash: "x", createdById: "u" });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("gives existing accounts a role with the rules, also when asked twice", async () => {
    const store = new RoleMembershipStore(testDb.db, {} as never);
    const grant = () =>
      store.grantRulesToApplications({
        role: { id: "role-x", name: "X", description: "x" },
        applicationIds: ["app", "gone"],
        accessRuleIds: ["ai.chat.read"],
      });
    expect(await grant()).toEqual({ applicationIds: ["app"] });
    expect(await grant()).toEqual({ applicationIds: ["app"] });
    expect(await testDb.db.select().from(schema.applicationRole)).toEqual([
      { applicationId: "app", roleId: "role-x" },
    ]);
    const rules = await testDb.db.select().from(schema.roleAccessRule);
    expect(rules).toMatchObject([{ roleId: "role-x", accessRuleId: "ai.chat.read" }]);
  });
});
