import { permissiveRegistries } from "./automation-writes.test-fakes";
/**
 * Integration test (real Postgres): the automation write service records each
 * `core.resource.*` lifecycle event in the transactional outbox THROUGH the
 * write's own transaction. A committed write leaves exactly one outbox row; an
 * emission that fails after its insert rolls back the row AND the write. A mock
 * transaction cannot prove either.
 *
 * Gated behind `CHECKSTACK_IT=1` (see `core/test-utils-backend/src/with-test-db.ts`).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { coreHooks } from "@checkstack/backend-api";
import { automationResourceTypes } from "@checkstack/automation-common";
import {
  createHookOutboxTable,
  createOutboxEmitHook,
  isIntegrationEnabled,
  readHookOutbox,
  withTestDb,
  type OutboxEmitHook,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createAutomationStore } from "./automation-store";
import { createAutomationWrites, type AutomationWrites } from "./automation-writes";
import * as schema from "./schema";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const INPUT = {
  name: "outbox-atomicity",
  status: "enabled" as const,
  definition: {
    name: "outbox-atomicity",
    triggers: [{ event: "incident.incident.created" }],
    conditions: [],
    actions: [],
    mode: "single",
    concurrency_scope: "automation",
    max_runs: 10,
  } as never,
  runAs: null,
};

describe.skipIf(!isIntegrationEnabled())(
  "automation lifecycle events are atomic with the write (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let outbox: OutboxEmitHook;
    let writes: AutomationWrites;

    const automationCount = async () =>
      (await testDb.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM automations`))
        .rows[0]!.n;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      await createHookOutboxTable({ pool: testDb.pool });
      outbox = createOutboxEmitHook();
      writes = createAutomationWrites({
        automationStore: createAutomationStore(testDb.db as never),
        registries: permissiveRegistries(),
        authClient: {} as never,
        emitHook: outbox.emitHook,
      });
    });
    afterAll(async () => {
      await testDb?.dispose();
    });
    beforeEach(async () => {
      outbox.failAfterInsert({ enabled: false });
      await testDb.pool.query(`DELETE FROM hook_outbox`);
      await testDb.pool.query(`DELETE FROM automations`);
    });

    it("create, update and delete each commit the row with exactly one outbox event", async () => {
      const { automation: created } = await writes.create({ input: INPUT });
      expect(await readHookOutbox({ pool: testDb.pool })).toEqual([
        {
          hook_id: coreHooks.resourceCreated.id,
          payload: {
            resourceType: automationResourceTypes.automation,
            ids: [created.id],
          },
        },
      ]);

      await testDb.pool.query(`DELETE FROM hook_outbox`);
      await writes.update({ input: { id: created.id, name: "renamed" } });
      expect(await readHookOutbox({ pool: testDb.pool })).toEqual([
        {
          hook_id: coreHooks.resourceUpdated.id,
          payload: {
            resourceType: automationResourceTypes.automation,
            ids: [created.id],
            changedFields: ["name"],
          },
        },
      ]);

      await testDb.pool.query(`DELETE FROM hook_outbox`);
      expect(await writes.delete({ id: created.id })).toBe(true);
      expect(await readHookOutbox({ pool: testDb.pool })).toEqual([
        {
          hook_id: coreHooks.resourceDeleted.id,
          payload: {
            resourceType: automationResourceTypes.automation,
            ids: [created.id],
          },
        },
      ]);
      expect(await automationCount()).toBe(0);
    });

    it("an emission that fails after its insert rolls back the outbox row and the create", async () => {
      outbox.failAfterInsert({ enabled: true });
      await expect(writes.create({ input: INPUT })).rejects.toThrow(
        "fails after the outbox insert",
      );
      expect(await readHookOutbox({ pool: testDb.pool })).toEqual([]);
      expect(await automationCount()).toBe(0);
    });

    it("a failing emission rolls back an update and a delete too, leaving the row untouched", async () => {
      const { automation: created } = await writes.create({ input: INPUT });
      await testDb.pool.query(`DELETE FROM hook_outbox`);

      outbox.failAfterInsert({ enabled: true });
      await expect(
        writes.update({ input: { id: created.id, name: "never-stored" } }),
      ).rejects.toThrow("fails after the outbox insert");
      await expect(writes.delete({ id: created.id })).rejects.toThrow(
        "fails after the outbox insert",
      );
      expect(await readHookOutbox({ pool: testDb.pool })).toEqual([]);
      const row = await testDb.pool.query<{ name: string }>(
        `SELECT name FROM automations WHERE id = $1`,
        [created.id],
      );
      expect(row.rows).toEqual([{ name: INPUT.name }]);
    });
  },
);
