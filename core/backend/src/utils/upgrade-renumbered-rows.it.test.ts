/**
 * Upgrading an install whose incidents were changed after they were created,
 * with the real incident migrations and the real runner, against a real
 * Postgres. One of them renumbers the rows and creates the UNIQUE index on the
 * number afterwards. Built before the renumbering, that index refuses it as soon
 * as the rows are not stored in creation order, which one changed row is enough
 * for. Gated behind `CHECKSTACK_IT=1`.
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

const INCIDENT_MIGRATIONS = path.resolve(
  import.meta.dir,
  "../../../incident-backend/drizzle",
);
const RENUMBERING = "0008_flippant_red_shift";

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ tag: z.string() })),
});

describe.skipIf(!isIntegrationEnabled())(
  "upgrading an install with changed incidents (Postgres)",
  () => {
    const folders: string[] = [];
    const dbs: TestDb<Record<string, never>>[] = [];

    afterEach(async () => {
      for (const db of dbs.splice(0)) await db.dispose();
      for (const dir of folders.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    /** A disposable copy of the chain, without the renumbering and what follows it. */
    function migrationsCopy({ released }: { released: boolean }): string {
      const dir = mkdtempSync(path.join(tmpdir(), "incident-chain-"));
      folders.push(dir);
      cpSync(INCIDENT_MIGRATIONS, dir, { recursive: true });
      if (released) {
        const file = path.join(dir, "meta", "_journal.json");
        const journal = journalSchema.parse(JSON.parse(readFileSync(file, "utf8")));
        const until = journal.entries.findIndex((entry) => entry.tag === RENUMBERING);
        expect(until).toBeGreaterThan(0);
        journal.entries.splice(until);
        writeFileSync(file, JSON.stringify(journal));
      }
      return dir;
    }

    /** Three incidents; the oldest was changed last, so it is stored last. */
    async function installedRelease(): Promise<TestDb<Record<string, never>>> {
      const db = await withTestDb({
        schema: {},
        migrationsFolder: migrationsCopy({ released: true }),
      });
      dbs.push(db);
      await db.pool.query(
        `INSERT INTO "incidents" ("id", "title", "severity", "created_at")
         SELECT 'i' || g, 'Incident ' || g, 'minor', timestamp '2026-01-01' + g * interval '1 day'
           FROM generate_series(1, 3) g`,
      );
      await db.pool.query(
        `UPDATE "incidents" SET "status" = 'resolved' WHERE "id" = 'i1'`,
      );
      return db;
    }

    const upgrade = (db: TestDb<Record<string, never>>) =>
      runPluginMigrations({
        pool: db.openPool().pool,
        migrationsFolder: migrationsCopy({ released: false }),
        migrationsSchema: db.schema,
      });

    async function expectNumberedInCreationOrder(
      db: TestDb<Record<string, never>>,
    ): Promise<void> {
      const rows = await db.pool.query(
        `SELECT "id", "number" FROM "incidents" ORDER BY "created_at"`,
      );
      expect(rows.rows).toEqual([
        { id: "i1", number: 1 },
        { id: "i2", number: 2 },
        { id: "i3", number: 3 },
      ]);
      const next = await db.pool.query(
        `INSERT INTO "incidents" ("id", "title", "severity") VALUES ('i4', 'Next', 'minor') RETURNING "number"`,
      );
      expect(next.rows).toEqual([{ number: 4 }]);
      await expect(
        db.pool.query(
          `INSERT INTO "incidents" ("id", "title", "severity", "number") VALUES ('i5', 'Same', 'minor', 4)`,
        ),
      ).rejects.toThrow("incidents_number_unique");
    }

    it("numbers them in creation order", async () => {
      const db = await installedRelease();
      await upgrade(db);
      await expectNumberedInCreationOrder(db);
    });

    it("continues an upgrade that stopped with the column and the index already there", async () => {
      const db = await installedRelease();
      const migration = readFileSync(
        path.join(INCIDENT_MIGRATIONS, `${RENUMBERING}.sql`),
        "utf8",
      ).split("--> statement-breakpoint");
      await db.pool.query(migration[0]);
      await db.pool.query(migration.at(-1) ?? "");
      // An old pod still works during the failed upgrade.
      await db.pool.query(
        `UPDATE "incidents" SET "status" = 'investigating' WHERE "id" = 'i2'`,
      );

      await upgrade(db);
      await expectNumberedInCreationOrder(db);
    });
  },
);
