/**
 * The automation list against a REAL Postgres: the order of its pages and what
 * a cleared description reads as are decided by the statements.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import { AutomationDefinitionSchema } from "@checkstack/automation-common";
import * as schema from "./schema";
import { createAutomationStore } from "./automation-store";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

let testDb: TestDb<typeof schema>;

const automation = (name: string) => ({
  name,
  description: "what it does",
  status: "enabled" as const,
  definition: AutomationDefinitionSchema.parse({
    name,
    triggers: [{ event: "incident.incident.created" }],
    conditions: [],
    actions: [],
  }),
  runAs: null,
});

describe.skipIf(!isIntegrationEnabled())("automation list", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("pages in one order, also after a row changed, and can clear a description", async () => {
    const store = createAutomationStore(testDb.db);
    for (const name of ["delta", "Bravo", "alpha", "charlie"]) {
      await store.create(automation(name));
    }
    const names = async () => {
      const pages = await Promise.all(
        [0, 2].map((offset) => store.list({ limit: 2, offset })),
      );
      return pages.flatMap((page) => page.items.map((item) => item.name));
    };
    expect(await names()).toEqual(["alpha", "Bravo", "charlie", "delta"]);

    const [first] = (await store.list({ limit: 1 })).items;
    const updated = await store.update({ id: first!.id, description: null });
    expect(updated.description).toBeUndefined();
    expect(await names()).toEqual(["alpha", "Bravo", "charlie", "delta"]);
  });
});
