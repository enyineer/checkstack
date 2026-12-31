/**
 * Populated-database check of the storage migration `0001_qualify_adapter_ids`
 * (the IT lane: `CHECKSTACK_IT=1`, a real Postgres).
 *
 * The full chain is applied to an empty schema first (a fresh install must
 * apply cleanly). Then rows written by the OLD code (bare adapter ids `postgres`,
 * `local`, `s3`: the object index, a move and a pod report) are seeded and the
 * migration's statements run again over them, exactly as the drizzle migrator
 * runs them. Every stored id must be qualified, nothing else may change, and a
 * second run must change nothing (idempotent).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "../core/test-utils-backend/src";
import * as storageSchema from "../core/storage-backend/src/schema";

const ROOT = path.resolve(import.meta.dir, "..");
const MIGRATIONS = path.join(ROOT, "core/storage-backend/drizzle");

describe.skipIf(!isIntegrationEnabled())(
  "storage migration 0001_qualify_adapter_ids on a populated database",
  () => {
    let testDb: TestDb<typeof storageSchema>;

    /** The migration's statements, split the way the drizzle migrator runs them. */
    const statements = (): string[] =>
      readFileSync(
        path.join(MIGRATIONS, "0001_qualify_adapter_ids.sql"),
        "utf8",
      )
        .split("--> statement-breakpoint")
        .map((statement) => statement.trim())
        .filter((statement) => statement.length > 0);

    const applyMigration = async () => {
      for (const statement of statements()) await testDb.pool.query(statement);
    };

    const snapshot = async () => ({
      objects: (
        await testDb.pool.query(
          "SELECT sha256, adapter_id FROM storage_object ORDER BY sha256",
        )
      ).rows,
      moves: (
        await testDb.pool.query(
          "SELECT size_class, target FROM storage_move ORDER BY size_class",
        )
      ).rows,
      reports: (
        await testDb.pool.query(
          "SELECT pod_id, adapter_id FROM storage_pod_report",
        )
      ).rows,
    });

    beforeAll(async () => {
      testDb = await withTestDb({
        schema: storageSchema,
        migrationsFolder: MIGRATIONS,
      });
    });

    afterAll(async () => {
      await testDb.dispose();
    });

    it("qualifies every stored adapter id, keeps everything else and is idempotent", async () => {
      await testDb.pool.query(
        `INSERT INTO storage_object (namespace, sha256, size, content_type, adapter_id) VALUES
         ('script-packages', 'a', 1, 'x', 'postgres'),
         ('voice-speech', 'b', 2, 'x', 's3'),
         ('voice-speech', 'c', 3, 'x', 'local'),
         ('voice-tts-clips', 'd', 4, 'x', 'postgres')`,
      );
      await testDb.pool.query(
        `INSERT INTO storage_move (size_class, status, target) VALUES ('large', 'running', 's3')`,
      );
      await testDb.pool.query(
        `INSERT INTO storage_pod_report (pod_id, adapter_id) VALUES ('pod-a', 'local')`,
      );
      await applyMigration();
      const migrated = await snapshot();

      expect(migrated.objects).toEqual([
        { sha256: "a", adapter_id: "storage-postgres.postgres" },
        { sha256: "b", adapter_id: "storage-s3.s3" },
        { sha256: "c", adapter_id: "storage-local.local" },
        { sha256: "d", adapter_id: "storage-postgres.postgres" },
      ]);
      expect(migrated.moves).toEqual([
        { size_class: "large", target: "storage-s3.s3" },
      ]);
      expect(migrated.reports).toEqual([
        { pod_id: "pod-a", adapter_id: "storage-local.local" },
      ]);

      await applyMigration();
      expect(await snapshot()).toEqual(migrated);
    });
  },
);
