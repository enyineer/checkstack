/**
 * The ALREADY-POPULATED upgrade, on a real Postgres (the IT lane):
 *
 * 1. a database at the previous release: this package's migrations 0000-0003
 *    applied, `script_package_blob` rows (Postgres- and S3-backed), the removed
 *    store plugin's `script_package_blob_data` table full of base64 archives,
 *    the old storage-config and GC-state rows, and an install-state manifest
 *    stamped with `blobSha256`;
 * 2. the new migrations are applied on top: no row is lost, `sha256` is added,
 *    `backend` becomes nullable, the two replaced tables are dropped;
 * 3. the startup import moves the archives into the storage platform: every
 *    Postgres-backed row gets the SHA-256 the manifest already carried, the
 *    unreadable S3 row is left for the reinstall self-heal, a second run is a
 *    no-op.
 *
 * `CHECKSTACK_IT=1 bun test core/script-packages-backend/src/legacy-migration.it.test.ts`
 */
import { prepareRuntimeMigrationsFolder } from "@checkstack/backend-api/host";
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import {
  sha256Hex,
  type StorageService,
} from "@checkstack/storage-backend-api";
import { blobSha256 } from "./blob-hash";
import {
  createLegacyPostgresReader,
  importLegacyBlobs,
} from "./legacy-blob-import";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import * as schema from "./schema";
import { createBlobIndexStore } from "./stores";

const FULL_FOLDER = path.resolve(import.meta.dir, "..", "drizzle");
// The schema the RELEASED plugin created, derived like the platform derives it
// (hyphens included), never copied from the code under test.
const LEGACY_SCHEMA = getPluginSchemaName("script-packages-store-postgres");

describe.skipIf(!isIntegrationEnabled())(
  "upgrade with existing package archives (real Postgres)",
  () => {
    let previousRelease: string;
    let testDb: TestDb<typeof schema>;
    const archives = {
      a: new Uint8Array(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256)),
      b: new Uint8Array(
        Array.from({ length: 123_457 }, (_, i) => (i * 13 + 5) % 256),
      ),
    };

    beforeAll(async () => {
      // The previous release = the migrations up to (not including) the one that
      // moved archives to the storage platform.
      previousRelease = mkdtempSync(
        path.join(tmpdir(), "sp-previous-release-"),
      );
      cpSync(FULL_FOLDER, previousRelease, { recursive: true });
      const journalPath = path.join(previousRelease, "meta", "_journal.json");
      const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
        entries: { tag: string }[];
      };
      const cutoff = journal.entries.findIndex((entry) =>
        entry.tag.startsWith("0004_"),
      );
      expect(cutoff).toBeGreaterThan(0);
      journal.entries = journal.entries.slice(0, cutoff);
      writeFileSync(journalPath, JSON.stringify(journal));

      testDb = await withTestDb({ schema, migrationsFolder: previousRelease });
      const sql = (text: string, values: unknown[] = []) =>
        testDb.pool.query(text, values);

      // The removed store plugin's table, as it existed in the previous release.
      await sql(`CREATE SCHEMA IF NOT EXISTS "${LEGACY_SCHEMA}"`);
      await sql(
        `DROP TABLE IF EXISTS "${LEGACY_SCHEMA}"."script_package_blob_data"`,
      );
      await sql(`CREATE TABLE "${LEGACY_SCHEMA}"."script_package_blob_data" (
      "integrity" text PRIMARY KEY NOT NULL, "data" text NOT NULL,
      "size_bytes" bigint NOT NULL, "created_at" timestamp DEFAULT now() NOT NULL)`);
      for (const [integrity, bytes] of [
        ["sha512-AAAA+/==", archives.a],
        ["sha512-BBBB+/==", archives.b],
      ] as const) {
        await sql(
          `INSERT INTO "${LEGACY_SCHEMA}"."script_package_blob_data" (integrity, data, size_bytes) VALUES ($1, $2, $3)`,
          [integrity, Buffer.from(bytes).toString("base64"), bytes.byteLength],
        );
      }
      // The index of the previous release (two Postgres-backed, one S3-backed).
      for (const [integrity, name, backend, size] of [
        ["sha512-AAAA+/==", "pkg-a", "postgres", archives.a.byteLength],
        ["sha512-BBBB+/==", "pkg-b", "postgres", archives.b.byteLength],
        ["sha512-CCCC+/==", "pkg-c", "s3", 42],
      ] as const) {
        await sql(
          `INSERT INTO "script_package_blob" (integrity, name, version, backend, size_bytes) VALUES ($1, $2, '1.0.0', $3, $4)`,
          [integrity, name, backend, size],
        );
      }
      await sql(
        `INSERT INTO "script_package_storage_config" (id, active_backend) VALUES ('singleton', 'postgres')`,
      );
      await sql(
        `INSERT INTO "script_package_blob_gc_state" (id, last_deleted) VALUES ('singleton', 3)`,
      );
      const manifest = [
        {
          name: "pkg-a",
          version: "1.0.0",
          integrity: "sha512-AAAA+/==",
          blobSha256: blobSha256(archives.a),
        },
        {
          name: "pkg-b",
          version: "1.0.0",
          integrity: "sha512-BBBB+/==",
          blobSha256: blobSha256(archives.b),
        },
      ];
      await sql(
        `INSERT INTO "script_package_install_state" (id, status, lockfile_hash, manifest) VALUES ('singleton', 'ready', 'hash-1', $1)`,
        [JSON.stringify(manifest)],
      );
      await sql(
        `INSERT INTO "script_packages" (name, version) VALUES ('pkg-a', '1.0.0')`,
      );
    });

    afterAll(async () => {
      await testDb.pool.query(
        `DROP SCHEMA IF EXISTS "${LEGACY_SCHEMA}" CASCADE`,
      );
      await testDb.dispose();
      rmSync(previousRelease, { recursive: true, force: true });
    });

    it("applies the new migration on top of populated tables without losing a row", async () => {
      const prepared = prepareRuntimeMigrationsFolder({
        migrationsFolder: FULL_FOLDER,
      });
      const client = await testDb.pool.connect();
      try {
        await client.query(`SET search_path = "${testDb.schema}"`);
        await migrate(drizzle(client), {
          migrationsFolder: prepared.folder,
          migrationsSchema: testDb.schema,
        });
      } finally {
        client.release();
        prepared.cleanup();
      }

      const rows = await testDb.pool.query(
        `SELECT integrity, name, sha256, backend, size_bytes FROM "script_package_blob" ORDER BY integrity`,
      );
      expect(rows.rows.map((row) => row.integrity)).toEqual([
        "sha512-AAAA+/==",
        "sha512-BBBB+/==",
        "sha512-CCCC+/==",
      ]);
      // Nothing imported yet: the SHA-256 is empty, the old backend is kept for the import.
      expect(rows.rows.every((row) => row.sha256 === null)).toBe(true);
      expect(rows.rows.map((row) => row.backend)).toEqual([
        "postgres",
        "postgres",
        "s3",
      ]);

      // Everything else the plugin owns is intact.
      const state = await testDb.pool.query(
        `SELECT manifest, lockfile_hash FROM "script_package_install_state"`,
      );
      expect(state.rows[0]?.lockfile_hash).toBe("hash-1");
      expect(state.rows[0]?.manifest).toHaveLength(2);
      expect(
        (await testDb.pool.query(`SELECT name FROM "script_packages"`)).rows,
      ).toHaveLength(1);

      // The two tables whose job moved to the storage platform are gone.
      const dropped = await testDb.pool.query(
        `SELECT to_regclass('"${testDb.schema}"."script_package_storage_config"') AS a,
              to_regclass('"${testDb.schema}"."script_package_blob_gc_state"') AS b`,
      );
      expect(dropped.rows[0]).toEqual({ a: null, b: null });
    });

    it("imports the old Postgres archives into the storage platform with the SHA-256 the manifest already carried", async () => {
      const stored = new Map<string, Uint8Array>();
      const storage = {
        put: async ({ sha256, body }: { sha256: string; body: unknown }) => {
          stored.set(sha256, body as Uint8Array);
          return {} as never;
        },
        has: async ({ sha256 }: { sha256: string }) => stored.has(sha256),
      } as unknown as Pick<StorageService, "put" | "has">;
      const index = createBlobIndexStore(testDb.db);
      const warnings: string[] = [];

      const first = await importLegacyBlobs({
        rows: await index.listLegacy(),
        readers: {
          postgres: createLegacyPostgresReader({ db: testDb.db as never }),
          // S3 was not configured for this instance: that row cannot be read.
        },
        storage,
        markImported: (args) => index.markImported(args),
        logger: { debug() {}, warn: (message) => void warnings.push(message) },
      });
      expect(first).toEqual({ imported: 2, unreadable: 1, failed: 0 });

      const rows = await testDb.pool.query(
        `SELECT integrity, sha256, backend, size_bytes FROM "script_package_blob" ORDER BY integrity`,
      );
      expect(rows.rows[0]).toMatchObject({
        sha256: sha256Hex({ bytes: archives.a }),
        backend: null,
      });
      expect(rows.rows[1]).toMatchObject({
        sha256: sha256Hex({ bytes: archives.b }),
        backend: null,
      });
      expect(rows.rows[2]).toMatchObject({ sha256: null, backend: "s3" });
      // Parity: the stored bytes are byte-for-byte the old archive.
      expect(stored.get(sha256Hex({ bytes: archives.b }))).toEqual(archives.b);
      // The manifest's recorded hash equals the imported one, so hosts verify as before.
      const manifest = (
        await testDb.pool.query(
          `SELECT manifest FROM "script_package_install_state"`,
        )
      ).rows[0]?.manifest as { integrity: string; blobSha256: string }[];
      for (const entry of manifest) {
        expect(await index.sha256For(entry.integrity)).toBe(entry.blobSha256);
      }
      expect(warnings).toHaveLength(1);

      // Idempotent: a second start finds only the unreadable row.
      const second = await importLegacyBlobs({
        rows: await index.listLegacy(),
        readers: {
          postgres: createLegacyPostgresReader({ db: testDb.db as never }),
        },
        storage,
        markImported: (args) => index.markImported(args),
        logger: { debug() {}, warn() {} },
      });
      expect(second).toEqual({ imported: 0, unreadable: 1, failed: 0 });
    });

    it("copes with an instance that never had the old Postgres store table", async () => {
      await testDb.pool.query(
        `DROP TABLE "${LEGACY_SCHEMA}"."script_package_blob_data"`,
      );
      const reader = createLegacyPostgresReader({ db: testDb.db as never });
      expect(await reader({ integrity: "sha512-AAAA+/==" })).toBeUndefined();
    });
  },
);
