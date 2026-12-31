/**
 * Provider-scoped provenance, ownership conflicts, cluster-wide sync locks and
 * the provenance read filter, against real Postgres (H3, M10, M2, L10).
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`. Runs
 * in a freshly created, self-cleaning schema.
 */
import { createAdvisoryLockService } from "@checkstack/backend-api/host";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { eq } from "drizzle-orm";

import { defineResource } from "@checkstack/common";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import {
  callRouter,
  createMockLogger,
  isIntegrationEnabled,
  teamPrincipal,
  userPrincipal,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createEntityKindRegistry } from "../kind-registry";
import { testDeleteProcedure } from "../test-delete-procedure";
import { createProviderTypeRegistry } from "../provider-types";
import { createGitOpsRouter } from "../router";
import { reconcileProvider } from "./reconciler";
import { createSyncLocks, providerSyncLockKey } from "./sync-locks";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

const systems = defineResource({
  plugin: { pluginId: "catalog" },
  id: "system",
  label: "System",
  labelPlural: "Systems",
  levels: { read: { description: "View systems" }, manage: { description: "Edit" } },
});

const manifest = (name: string) => `apiVersion: ${CHECKSTACK_API_VERSION}
kind: System
metadata:
  name: ${name}
spec: {}`;

/** An in-memory "System" store standing in for the owning plugin's service. */
function buildWorld({
  createLatencyMs = 20,
  failCreates = 0,
}: {
  /** How long creating an object takes. */
  createLatencyMs?: number;
  /** How many creates fail (after the latency) before they succeed. */
  failCreates?: number;
} = {}) {
  let failuresLeft = failCreates;
  const objects = new Map<string, string>();
  const created: string[] = [];
  const deleted: string[] = [];
  const kindRegistry = createEntityKindRegistry();
  kindRegistry.register({
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "System", label: "System",
    specSchema: z.object({}),
    readAccess: systems.rules.read,
    reconcile: async ({ entity, existingEntityId }) => {
      if (existingEntityId && objects.has(existingEntityId)) {
        return { entityId: existingEntityId };
      }
      // A little latency so concurrent claims really overlap.
      await new Promise((r) => setTimeout(r, createLatencyMs));
      if (failuresLeft > 0) {
        failuresLeft--;
        throw new Error("the owning service is unavailable");
      }
      const id = crypto.randomUUID();
      objects.set(id, entity.metadata.name);
      created.push(id);
      return { entityId: id };
    },
    deleteProcedure: testDeleteProcedure(),
    delete: async ({ entityId }) => {
      if (entityId) {
        objects.delete(entityId);
        deleted.push(entityId);
      }
    },
  });
  return { objects, created, deleted, kindRegistry };
}

describe.skipIf(!isIntegrationEnabled())(
  "GitOps provider scoping (shared Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    const logger = createMockLogger();

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
    });
    afterAll(async () => {
      await testDb?.dispose();
    });
    beforeEach(async () => {
      await testDb.pool.query("DELETE FROM provenance_events");
      await testDb.pool.query("DELETE FROM provenance");
      await testDb.pool.query("DELETE FROM providers");
      for (const id of ["prov-a", "prov-b"]) {
        await testDb.db.insert(schema.providers).values({
          id,
          type: "github",
          target: `org/${id}`,
          pathPattern: "**/*.yaml",
          deletionPolicy: "auto",
        });
      }
    });

    const sync = ({
      world,
      providerId,
      names,
      withClaim,
    }: {
      world: ReturnType<typeof buildWorld>;
      providerId: string;
      names: string[];
      withClaim?: ReturnType<typeof createSyncLocks>["withClaim"];
    }) =>
      reconcileProvider({
        providerId,
        providerType: "github",
        target: `org/${providerId}`,
        pathPattern: "**/*.yaml",
        deletionPolicy: "auto",
        db: testDb.db,
        logger,
        kindRegistry: world.kindRegistry,
        secretStore: { resolve: async () => "" },
        withClaim,
        scraper: {
          discoverFiles: async () =>
            ({
              unread: [],
              files: names.map((name) => ({
                repository: `org/${providerId}`,
                filePath: `${name}.yaml`,
                branch: "main",
                content: manifest(name),
              })),
            }),
        },
      });

    const rowsOf = (providerId: string) =>
      testDb.db
        .select()
        .from(schema.provenance)
        .where(eq(schema.provenance.providerId, providerId));

    it("a second provider cannot take over, then delete, an object another provider owns", async () => {
      const world = buildWorld();
      await sync({ world, providerId: "prov-a", names: ["payments-api"] });
      expect(world.created).toHaveLength(1);
      const ownerId = world.created[0]!;

      const resultB = await sync({ world, providerId: "prov-b", names: ["payments-api"] });
      expect(resultB.errors).toBe(1);
      // B never reconciled into A's object.
      expect(world.created).toHaveLength(1);
      const [rowB] = await rowsOf("prov-b");
      expect(rowB?.status).toBe("error");
      expect(rowB?.entityId.startsWith("pending-")).toBe(true);
      expect(rowB?.errorMessage).toContain("already managed by another GitOps provider");
      const [rowA] = await rowsOf("prov-a");
      expect(rowA?.entityId).toBe(ownerId);
      expect(rowA?.filePath).toBe("payments-api.yaml");
      expect(rowA?.repository).toBe("org/prov-a");

      // B dropping its file never deletes A's object.
      await sync({ world, providerId: "prov-b", names: [] });
      expect(world.deleted).toEqual([]);
      expect(world.objects.has(ownerId)).toBe(true);
      expect(await rowsOf("prov-b")).toEqual([]);

      // A dropping its file deletes A's own object.
      await sync({ world, providerId: "prov-a", names: [] });
      expect(world.deleted).toEqual([ownerId]);
    });

    it("concurrent first syncs of one name by two providers create it once (claim lock)", async () => {
      const world = buildWorld();
      const lockPool = testDb.openPool({ max: 4 });
      const locks = createSyncLocks({
        advisoryLock: createAdvisoryLockService(lockPool.pool),
      });
      const [a, b] = await Promise.all([
        sync({ world, providerId: "prov-a", names: ["shared"], withClaim: locks.withClaim }),
        sync({ world, providerId: "prov-b", names: ["shared"], withClaim: locks.withClaim }),
      ]);
      expect(world.created).toHaveLength(1);
      expect(a.errors + b.errors).toBe(1);
      const owners = await testDb.pool.query(
        "SELECT provider_id FROM provenance WHERE entity_name = 'shared' AND entity_id NOT LIKE 'pending-%'",
      );
      expect(owners.rows).toHaveLength(1);
    });

    it("N5: a reconcile longer than the lock pool's idle-in-transaction timeout completes and stays tracked", async () => {
      const world = buildWorld({ createLatencyMs: 900 });
      // The production lock pool aborts a lock transaction idle for longer
      // than DATABASE_LOCK_IDLE_TX_TIMEOUT_MS; this one does so after 250 ms.
      const lockPool = testDb.openPool({ max: 4 });
      lockPool.pool.on("connect", (client) => {
        void client.query("SET idle_in_transaction_session_timeout = 250");
      });
      const locks = createSyncLocks({
        advisoryLock: createAdvisoryLockService(lockPool.pool),
      });
      const result = await sync({
        world,
        providerId: "prov-a",
        names: ["slow"],
        withClaim: locks.withClaim,
      });
      expect(result).toMatchObject({ created: 1, errors: 0 });
      expect(world.created).toHaveLength(1);
      const [row] = await rowsOf("prov-a");
      expect(row).toMatchObject({ status: "synced", entityId: world.created[0] });
    });

    it("N5: a reconcile that fails after the claim keeps the name claimed, never an untracked object", async () => {
      const world = buildWorld({ failCreates: 1 });
      const lockPool = testDb.openPool({ max: 4 });
      const locks = createSyncLocks({
        advisoryLock: createAdvisoryLockService(lockPool.pool),
      });
      const first = await sync({
        world,
        providerId: "prov-a",
        names: ["flaky"],
        withClaim: locks.withClaim,
      });
      expect(first.errors).toBe(1);
      expect(world.created).toEqual([]);
      const [claimed] = await rowsOf("prov-a");
      expect(claimed?.entityId.startsWith("claimed-")).toBe(true);
      expect(claimed?.status).toBe("error");

      // The claim holds the name: another provider cannot create it meanwhile.
      const other = await sync({
        world,
        providerId: "prov-b",
        names: ["flaky"],
        withClaim: locks.withClaim,
      });
      expect(other.errors).toBe(1);
      const [rowB] = await rowsOf("prov-b");
      expect(rowB?.errorMessage).toContain("already managed by another GitOps provider");
      expect(world.created).toEqual([]);

      // The claimant's next sync creates and tracks the object.
      const retry = await sync({
        world,
        providerId: "prov-a",
        names: ["flaky"],
        withClaim: locks.withClaim,
      });
      expect(retry).toMatchObject({ created: 1, errors: 0 });
      const [owned] = await rowsOf("prov-a");
      expect(owned).toMatchObject({ status: "synced", entityId: world.created[0] });

      // A claim names no object: dropping the file deletes nothing it does not own.
      await sync({ world, providerId: "prov-b", names: [] });
      expect(world.deleted).toEqual([]);
    });

    it("N5: without the lock the one-owner index still lets only one concurrent claim through", async () => {
      const world = buildWorld();
      const [a, b] = await Promise.all([
        sync({ world, providerId: "prov-a", names: ["raced"] }),
        sync({ world, providerId: "prov-b", names: ["raced"] }),
      ]);
      expect(world.created).toHaveLength(1);
      expect(a.errors + b.errors).toBe(1);
      const loser = a.errors === 1 ? "prov-a" : "prov-b";
      const [row] = await rowsOf(loser);
      expect(row?.entityId.startsWith("pending-")).toBe(true);
      expect(row?.errorMessage).toContain("already managed by another GitOps provider");
    });

    it("holds the provider sync lock across pods (two pools)", async () => {
      const podA = createAdvisoryLockService(testDb.openPool().pool);
      const podB = createAdvisoryLockService(testDb.openPool().pool);
      const held = await podA.tryAcquire(providerSyncLockKey({ providerId: "prov-a" }));
      expect(held).not.toBeNull();
      expect(
        await podB.tryAcquire(providerSyncLockKey({ providerId: "prov-a" })),
      ).toBeNull();
      const other = await podB.tryAcquire(providerSyncLockKey({ providerId: "prov-b" }));
      expect(other).not.toBeNull();
      await other?.release();
      await held?.release();
      const again = await podB.tryAcquire(providerSyncLockKey({ providerId: "prov-a" }));
      expect(again).not.toBeNull();
      await again?.release();
    });

    it("the database refuses a second owner of one (kind, name)", async () => {
      const insert = (providerId: string, entityId: string) =>
        testDb.db.insert(schema.provenance).values({
          id: crypto.randomUUID(),
          apiVersion: CHECKSTACK_API_VERSION,
          namespace: "checkstack.dev",
          kind: "System",
          entityName: "dup",
          entityId,
          providerId,
          repository: "r",
          filePath: "f",
          lastSyncHash: "h",
        });
      await insert("prov-a", "obj-1");
      // A conflict placeholder of another provider is allowed...
      await insert("prov-b", "pending-1");
      // ...a second real owner is not.
      await expect(
        (async () => {
          await insert("prov-b", "obj-2");
        })(),
      ).rejects.toThrow();
    });

    it("the 0005 migration keeps one owner per name when duplicates exist", async () => {
      const dropIndexes = async (suffix: string) => {
        await testDb.pool.query(`DROP INDEX provenance_provider_${suffix}`);
        await testDb.pool.query(`DROP INDEX provenance_owner_${suffix}`);
      };
      await dropIndexes("identity_unique");
      // 0005 predates namespaces.
      await testDb.pool.query(
        "ALTER TABLE provenance ALTER COLUMN namespace SET DEFAULT 'checkstack.dev'",
      );
      const row = (id: string, providerId: string, entityId: string, status: string, at: string) =>
        testDb.pool.query(
          `INSERT INTO provenance (id, api_version, kind, entity_name, entity_id, provider_id, repository, file_path, last_sync_hash, status, created_at)
           VALUES ($1, 'v', 'System', 'raced', $2, $3, 'r', 'f', 'h', $4, $5)`,
          [id, entityId, providerId, status, at],
        );
      await row("keep", "prov-a", "obj-1", "synced", "2024-01-01");
      await row("same-provider-dup", "prov-a", "obj-2", "synced", "2024-01-02");
      await row("other-provider-dup", "prov-b", "obj-3", "synced", "2024-01-03");
      await row("placeholder", "prov-b", "pending-9", "error", "2024-01-04");

      const sqlText = readFileSync(
        resolve(migrationsFolder, "0005_safe_sue_storm.sql"),
        "utf8",
      );
      for (const statement of sqlText.split("--> statement-breakpoint")) {
        await testDb.pool.query(statement);
      }
      const kept = await testDb.pool.query(
        "SELECT id FROM provenance WHERE entity_name = 'raced' ORDER BY id",
      );
      expect(kept.rows.map((r: { id: string }) => r.id)).toEqual(["keep"]);

      // Back to the current schema for the tests that follow.
      await dropIndexes("kind_name_unique");
      await testDb.pool.query(
        "ALTER TABLE provenance ALTER COLUMN namespace DROP DEFAULT",
      );
      const current = readdirSync(migrationsFolder).find((file) =>
        file.startsWith("0011_"),
      )!;
      for (const statement of readFileSync(resolve(migrationsFolder, current), "utf8")
        .split("--> statement-breakpoint")
        .filter((text) => text.includes("CREATE UNIQUE INDEX"))) {
        await testDb.pool.query(statement);
      }
    });

    describe("provenance read filter and orphan confirmation", () => {
      const buildRouter = (world: ReturnType<typeof buildWorld>) =>
        createGitOpsRouter({
          database: testDb.db,
          queueManager: {} as never,
          kindRegistry: world.kindRegistry,
          providerTypes: createProviderTypeRegistry(),
          secretResolver: {} as never,
          logger: { debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
        });

      it("listProvenance pages over readable objects only, with a matching total", async () => {
        const world = buildWorld();
        await sync({ world, providerId: "prov-a", names: ["one", "two", "three"] });
        await sync({ world, providerId: "prov-b", names: ["one"] }); // conflict placeholder
        const router = buildRouter(world);
        const [rowOne] = await testDb.db
          .select()
          .from(schema.provenance)
          .where(eq(schema.provenance.entityName, "two"));
        const readable = rowOne!.entityId;

        const team = await callRouter({
          procedure: router.listProvenance,
          input: { limit: 10, offset: 0 },
          as: teamPrincipal({
            rules: ["gitops.provenance.read"],
            grants: [{ objectType: "catalog.system", objectId: readable, role: "viewer" }],
          }),
        });
        expect(team.total).toBe(1);
        expect(team.items.map((item) => item.entityName)).toEqual(["two"]);

        const none = await callRouter({
          procedure: router.listProvenance,
          input: { limit: 10, offset: 0 },
          as: userPrincipal({ rules: ["gitops.provenance.read"] }),
        });
        expect(none.total).toBe(0);
        expect(none.items).toEqual([]);

        const reader = await callRouter({
          procedure: router.listSyncedProvenance,
          input: {},
          as: userPrincipal({
            rules: ["gitops.provenance.read", systems.rules.read.qualifiedId],
          }),
        });
        expect(reader.items).toHaveLength(3);

        const admin = await callRouter({
          procedure: router.listProvenance,
          input: { limit: 10, offset: 0 },
          as: userPrincipal({
            rules: ["gitops.provenance.read", "gitops.provider.read"],
          }),
        });
        // The admin page sees the conflict placeholder too.
        expect(admin.total).toBe(4);

        const hidden = await callRouter({
          procedure: router.getProvenance,
          input: { kind: "System", entityName: "one" },
          as: teamPrincipal({
            rules: ["gitops.provenance.read"],
            grants: [{ objectType: "catalog.system", objectId: readable, role: "viewer" }],
          }),
        });
        expect(hidden).toBeNull();
      });

      it("confirming an orphaned placeholder removes it without calling the kind's delete", async () => {
        const world = buildWorld();
        const id = crypto.randomUUID();
        await testDb.db.insert(schema.provenance).values({
          id,
          apiVersion: CHECKSTACK_API_VERSION,
          namespace: "checkstack.dev",
          kind: "System",
          entityName: "never-created",
          entityId: "pending-abc",
          providerId: "prov-a",
          repository: "r",
          filePath: "f",
          lastSyncHash: "h",
          status: "orphaned",
        });
        const result = await callRouter({
          procedure: buildRouter(world).confirmOrphanDeletion,
          input: { provenanceId: id },
        });
        expect(result.success).toBe(true);
        expect(world.deleted).toEqual([]);
        expect(await rowsOf("prov-a")).toEqual([]);
      });
    });
  },
);
