import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { PageStore } from "./page-store";
import * as schema from "./schema";
import { OncallService } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())("on-call lists (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("a native schedule is not listed as an external one", async () => {
    const service = new OncallService(testDb.db);
    await testDb.db.insert(schema.schedules).values([
      { id: "native", name: "Native", timeZone: "UTC" },
      {
        id: "mirrored",
        name: "Mirrored",
        timeZone: "UTC",
        providerId: "integration-x.goalert",
        externalScheduleId: "ext",
        providerConfigRef: "conn",
      },
    ]);
    expect((await service.listExternalSchedules()).map((s) => s.id)).toEqual([
      "mirrored",
    ]);
  });

  it("names each system of a view once", async () => {
    const store = new PageStore(testDb.db);
    const page = (id: string, systemId: string, status: string) =>
      testDb.pool.query(
        `INSERT INTO pages (id, system_id, title, source, status, dedupe_key, opened_at)
         VALUES ($1, $2, 't', 'manual', $3, $1, now())`,
        [id, systemId, status],
      );
    await page("a1", "sys-a", "resolved");
    await page("a2", "sys-a", "expired");
    await page("b1", "sys-b", "open");
    expect(await store.pageSystemIds({ filter: "history" })).toEqual(["sys-a"]);
    expect((await store.pageSystemIds({ filter: "all" })).toSorted()).toEqual([
      "sys-a",
      "sys-b",
    ]);
  });
});
