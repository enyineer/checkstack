/**
 * Upgrading an install from before the catalog names became unique regardless
 * of case, with the real catalog migrations and the real runner, against a real
 * Postgres. That migration drops the released unique indexes, renames the rows
 * that clash, and creates the indexes again under the same names, so it must
 * find the released ones. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { z } from "zod";
import { runPluginMigrations } from "./run-plugin-migrations";

setDefaultTimeout(60_000);

const CATALOG_MIGRATIONS = path.resolve(
  import.meta.dir,
  "../../../catalog-backend/drizzle",
);
const REBUILDS_NAME_INDEXES = "0006_optimal_gamora";

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ tag: z.string() })),
});

describe.skipIf(!isIntegrationEnabled())(
  "upgrading across a migration that replaces a unique index (Postgres)",
  () => {
    const folders: string[] = [];
    const dbs: TestDb<Record<string, never>>[] = [];

    afterEach(async () => {
      for (const db of dbs.splice(0)) await db.dispose();
      for (const dir of folders.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    /** A disposable copy of the chain, optionally without `before` and what follows it. */
    function migrationsCopy({ before }: { before?: string } = {}): string {
      const dir = mkdtempSync(path.join(tmpdir(), "catalog-chain-"));
      folders.push(dir);
      cpSync(CATALOG_MIGRATIONS, dir, { recursive: true });
      if (before) {
        const file = path.join(dir, "meta", "_journal.json");
        const journal = journalSchema.parse(JSON.parse(readFileSync(file, "utf8")));
        const until = journal.entries.findIndex((entry) => entry.tag === before);
        expect(until).toBeGreaterThan(0);
        journal.entries.splice(until);
        writeFileSync(file, JSON.stringify(journal));
      }
      return dir;
    }

    it("keeps the released index for the migration, which replaces it", async () => {
      const db = await withTestDb({
        schema: {},
        migrationsFolder: migrationsCopy({ before: REBUILDS_NAME_INDEXES }),
      });
      dbs.push(db);
      await db.pool.query(
        `INSERT INTO "groups" ("id", "name", "created_at")
         VALUES ('a', 'Api', '2026-01-01'), ('b', 'api', '2026-01-02')`,
      );

      await runPluginMigrations({
        pool: db.openPool().pool,
        migrationsFolder: migrationsCopy(),
        migrationsSchema: db.schema,
      });

      const rows = await db.pool.query(`SELECT "id", "name" FROM "groups" ORDER BY "id"`);
      expect(rows.rows).toEqual([
        { id: "a", name: "Api" },
        { id: "b", name: "api (2)" },
      ]);
      const indexes = await db.pool.query<{ indexname: string }>(
        `SELECT indexname FROM pg_indexes
          WHERE schemaname = $1 AND indexname LIKE '%_name_unique' AND indexdef LIKE '%lower(%'
          ORDER BY indexname`,
        [db.schema],
      );
      expect(indexes.rows.map((row) => row.indexname)).toEqual([
        "environments_name_unique",
        "groups_name_unique",
        "systems_name_unique",
      ]);
    });
  },
);
