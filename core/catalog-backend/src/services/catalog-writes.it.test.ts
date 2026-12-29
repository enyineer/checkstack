/**
 * Integration test (real Postgres): the catalog write service over the real
 * EntityService. Pins that the `.returning()` result of each delete drives the
 * `core.resource.deleted` emission: one delete emits exactly the deleted id,
 * and deleting a missing id emits nothing. Mocked stores cannot prove it.
 *
 * Gated behind `CHECKSTACK_IT=1` (see `core/test-utils-backend/src/with-test-db.ts`);
 * the CI integration step runs every `*.it.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it, mock } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { sql } from "drizzle-orm";
import type { EmitHookFn, OutboxExecutor } from "@checkstack/backend-api";
import { coreHooks, emitResourceLifecycle } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { EntityService } from "./entity-service";
import { createCatalogWriteService } from "./catalog-writes";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())(
  "catalog deletes emit core.resource.deleted (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let store: EntityService;
    let emitted: { id: string; payload: unknown }[];
    let writes: ReturnType<typeof createCatalogWriteService>;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      store = new EntityService(testDb.db);
      emitted = [];
      const emitHook = (async ({
        hook,
        payload,
      }: {
        hook: { id: string };
        payload: unknown;
      }) => {
        emitted.push({ id: hook.id, payload });
      }) as unknown as EmitHookFn;
      writes = createCatalogWriteService({
        store,
        authClient: { keepChildrenPrivate: async () => {} },
        notificationClient: {
          upsertNotificationResource: mock(async () => {}),
          removeNotificationResource: mock(async () => {}),
          setNotificationResourceParents: mock(async () => {}),
        } as never,
        cache: {
          invalidateTopology: async () => 0,
          invalidateContacts: async () => {},
        },
        logger: createMockLogger(),
        getEmitHook: () => emitHook,
      });
    });

    afterAll(async () => {
      await testDb.dispose();
    });

    const deletedEvents = () =>
      emitted.filter((e) => e.id === coreHooks.resourceDeleted.id);

    it("a system delete emits exactly the deleted id; a missing id emits nothing", async () => {
      const system = await store.createSystem({ name: "it-del-system" });
      emitted.length = 0;
      await writes.deleteSystem({ id: system!.id });
      expect(deletedEvents()).toEqual([
        {
          id: coreHooks.resourceDeleted.id,
          payload: { resourceType: catalogResourceTypes.system, ids: [system!.id] },
        },
      ]);
      emitted.length = 0;
      await writes.deleteSystem({ id: system!.id }); // already gone
      await writes.deleteSystem({ id: crypto.randomUUID() });
      expect(deletedEvents()).toEqual([]);
    });

    it("a group delete emits exactly the deleted id; a missing id emits nothing", async () => {
      const group = await store.createGroup({ name: "it-del-group" });
      emitted.length = 0;
      await writes.deleteGroup({ id: group!.id });
      expect(deletedEvents()).toEqual([
        {
          id: coreHooks.resourceDeleted.id,
          payload: { resourceType: catalogResourceTypes.group, ids: [group!.id] },
        },
      ]);
      emitted.length = 0;
      await writes.deleteGroup({ id: crypto.randomUUID() });
      expect(deletedEvents()).toEqual([]);
    });

    it("an environment delete emits exactly the deleted id; a missing id emits nothing", async () => {
      const env = await store.createEnvironment({ name: "it-del-env" });
      emitted.length = 0;
      await writes.deleteEnvironment({ id: env!.id });
      expect(deletedEvents()).toEqual([
        {
          id: coreHooks.resourceDeleted.id,
          payload: { resourceType: catalogResourceTypes.environment, ids: [env!.id] },
        },
      ]);
      emitted.length = 0;
      await writes.deleteEnvironment({ id: crypto.randomUUID() });
      expect(deletedEvents()).toEqual([]);
    });
  },
);

/**
 * The outbox hooks are recorded in `hook_outbox` THROUGH the write's
 * transaction. That table belongs to core/backend's migrations, so the test
 * schema gets the same DDL (core/backend/drizzle/0006_*.sql) and the fake
 * `emitHook` runs the very INSERT `createPostgresHookOutboxStore` runs, on the
 * `tx` it is handed. Real rollback behavior is what a mock cannot prove.
 */
describe.skipIf(!isIntegrationEnabled())(
  "catalog lifecycle events are atomic with the write (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let store: EntityService;
    let writes: ReturnType<typeof createCatalogWriteService>;
    let failAfterInsert = false;

    const insertOutboxRow = async ({
      tx,
      hookId,
      payload,
    }: {
      tx: OutboxExecutor;
      hookId: string;
      payload: unknown;
    }) => {
      await tx.execute(
        sql`INSERT INTO "hook_outbox" ("hook_id", "queue_id", "payload", "meta") VALUES (${hookId}, ${hookId}, ${JSON.stringify(payload)}::jsonb, ${"{}"}::jsonb)`,
      );
    };

    const emitHook = (async ({
      hook,
      payload,
      tx,
    }: {
      hook: { id: string };
      payload: unknown;
      tx?: OutboxExecutor;
    }) => {
      if (!tx) throw new Error("emitted without the write's transaction");
      await insertOutboxRow({ tx, hookId: hook.id, payload });
      if (failAfterInsert) throw new Error("fails after the outbox insert");
    }) as unknown as EmitHookFn;

    const outboxRows = async () => {
      const result = await testDb.pool.query<{
        hook_id: string;
        payload: { resourceType: string; ids: string[]; changedFields?: string[] };
      }>(`SELECT hook_id, payload FROM hook_outbox ORDER BY id`);
      return result.rows;
    };
    const clearOutbox = () => testDb.pool.query(`DELETE FROM hook_outbox`);

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      await testDb.pool.query(`
        CREATE TABLE "hook_outbox" (
          "id" bigserial PRIMARY KEY NOT NULL,
          "hook_id" text NOT NULL,
          "queue_id" text NOT NULL,
          "payload" jsonb NOT NULL,
          "meta" jsonb NOT NULL,
          "created_at" timestamp DEFAULT now() NOT NULL,
          "claimed_until" timestamp,
          "attempts" integer DEFAULT 0 NOT NULL,
          "dispatched_at" timestamp,
          "last_error" text
        )`);
      store = new EntityService(testDb.db);
      writes = createCatalogWriteService({
        store,
        authClient: { keepChildrenPrivate: async () => {} },
        notificationClient: {
          upsertNotificationResource: mock(async () => {}),
          removeNotificationResource: mock(async () => {}),
          setNotificationResourceParents: mock(async () => {}),
        } as never,
        cache: {
          invalidateTopology: async () => 0,
          invalidateContacts: async () => {},
        },
        logger: createMockLogger(),
        getEmitHook: () => emitHook,
      });
    });

    afterAll(async () => {
      await testDb.dispose();
    });

    it("a create, update and delete each leave exactly one outbox row", async () => {
      await clearOutbox();
      const system = await writes.createSystem({ data: { name: "it-atomic-sys" } });
      expect(await outboxRows()).toEqual([
        {
          hook_id: coreHooks.resourceCreated.id,
          payload: { resourceType: catalogResourceTypes.system, ids: [system.id] },
        },
      ]);

      await clearOutbox();
      await writes.updateSystem({ id: system.id, data: { description: "d" } });
      expect(await outboxRows()).toEqual([
        {
          hook_id: coreHooks.resourceUpdated.id,
          payload: {
            resourceType: catalogResourceTypes.system,
            ids: [system.id],
            changedFields: ["description"],
          },
        },
      ]);

      await clearOutbox();
      await writes.deleteSystem({ id: system.id });
      expect(await outboxRows()).toEqual([
        {
          hook_id: coreHooks.resourceDeleted.id,
          payload: { resourceType: catalogResourceTypes.system, ids: [system.id] },
        },
      ]);
      expect(await store.getSystem(system.id)).toBeUndefined();
    });

    it("an emission that fails AFTER its outbox insert rolls back the row and the write", async () => {
      await clearOutbox();
      failAfterInsert = true;
      try {
        await expect(
          writes.createSystem({ data: { name: "it-atomic-rollback" } }),
        ).rejects.toThrow("fails after the outbox insert");
      } finally {
        failAfterInsert = false;
      }
      // Neither the system nor its outbox row survived.
      expect(await outboxRows()).toEqual([]);
      expect(await store.getSystemByName("it-atomic-rollback")).toBeUndefined();

      const survivor = await store.createSystem({ name: "it-atomic-survivor" });
      await clearOutbox();
      failAfterInsert = true;
      try {
        await expect(writes.deleteSystem({ id: survivor!.id })).rejects.toThrow(
          "fails after the outbox insert",
        );
      } finally {
        failAfterInsert = false;
      }
      expect(await outboxRows()).toEqual([]);
      expect(await store.getSystem(survivor!.id)).toBeDefined();
    });

    it("a failure after the emit inside the transaction leaves no outbox row and no write", async () => {
      await clearOutbox();
      await expect(
        store.inTransaction({
          run: async ({ tx, store: txStore }) => {
            const row = await txStore.createGroup({ name: "it-atomic-group" });
            await emitResourceLifecycle({
              emitHook,
              tx,
              event: "created",
              resourceType: catalogResourceTypes.group,
              ids: [row!.id],
            });
            throw new Error("boom after emit");
          },
        }),
      ).rejects.toThrow("boom after emit");
      expect(await outboxRows()).toEqual([]);
      const groups = await store.getGroups();
      expect(groups.some((g) => g.name === "it-atomic-group")).toBe(false);
    });
  },
);
