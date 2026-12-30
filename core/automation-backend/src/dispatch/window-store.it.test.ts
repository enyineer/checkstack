/**
 * Window counting against a REAL Postgres: deliveries that overlap run in
 * separate transactions, which a fake cannot show.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createWindowStore } from "./window-store";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "../..", "drizzle");

let testDb: TestDb<typeof schema>;

describe.skipIf(!isIntegrationEnabled())("window store", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    await testDb.pool.query(
      `INSERT INTO automations (id, name, definition) VALUES ('a', 'a', '{}')`,
    );
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("sees the threshold crossed once when occurrences arrive together", async () => {
    const store = createWindowStore(testDb.db);
    for (let round = 0; round < 10; round += 1) {
      const fired = await Promise.all(
        [1, 2, 3].map((n) =>
          store.recordAndCount({
            automationId: "a",
            triggerId: "t",
            eventId: "e",
            contextKey: `round-${round}`,
            dispatchKey: `${round}-${n}`,
            occurredAt: new Date(),
            windowMinutes: 60,
            threshold: 3,
            refire: "once",
          }),
        ),
      );
      expect(fired.filter(Boolean)).toHaveLength(1);
    }
  });
});
