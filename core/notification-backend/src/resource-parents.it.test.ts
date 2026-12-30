/**
 * Integration test (real Postgres) of replacing a resource's notification
 * parents. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { replaceResourceParents } from "./resource-parents";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("replaceResourceParents (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  it("keeps the old parents when the new ones cannot be written", async () => {
    const child = { childTargetTypeId: "catalog.system", childResourceKey: "s1" };
    const parent = (key: string) => ({
      parentTargetTypeId: "catalog.group",
      parentResourceKey: key,
    });
    const keys = async () =>
      (await testDb.db.select().from(schema.notificationResourceParents)).map(
        (row) => row.parentResourceKey,
      );
    await replaceResourceParents({ db: testDb.db, ...child, parents: [parent("g1")] });
    // Postgres refuses a NUL byte in text.
    await expect(
      replaceResourceParents({ db: testDb.db, ...child, parents: [parent("g\u0000")] }),
    ).rejects.toThrow();
    expect(await keys()).toEqual(["g1"]);
    await replaceResourceParents({ db: testDb.db, ...child, parents: [parent("g2")] });
    expect(await keys()).toEqual(["g2"]);
  });
});
