/**
 * `setSizeCapConfig` names the limits it changes (`partialUpdate` input); a
 * limit it leaves out keeps its stored value, on a real Postgres. Gated behind
 * `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { resolve } from "node:path";
import type { SafeDatabase } from "@checkstack/backend-api";
import { scriptPackagesContract } from "@checkstack/script-packages-common";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { createSizeCapStore } from "./stores";

setDefaultTimeout(60_000);

describe.skipIf(!isIntegrationEnabled())("size cap store (Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({
      schema,
      migrationsFolder: resolve(import.meta.dir, "..", "drizzle"),
    });
  });
  afterAll(async () => testDb?.dispose());

  it("naming one limit keeps the stored value of the other", async () => {
    const store = createSizeCapStore(testDb.db as unknown as SafeDatabase<typeof schema>);
    await store.set({ warnBytes: 111, blockBytes: 999 });
    const input = scriptPackagesContract.setSizeCapConfig["~orpc"].inputSchema!.parse({
      warnBytes: 222,
    }) as Partial<{ warnBytes: number; blockBytes: number }>;
    await store.set(input);
    expect(await store.get()).toEqual({ warnBytes: 222, blockBytes: 999 });
  });
});
