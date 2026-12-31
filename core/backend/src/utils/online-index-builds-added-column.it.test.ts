/**
 * Online index builds for an index on a column the SAME pending batch adds,
 * against a real Postgres (the IT lane's `CHECKSTACK_IT_PG_URL`).
 *
 * Regression for the boot warning "Online build of index
 * plugin_notification.notifications_user_idempotency_uq ... column
 * "idempotency_key" does not exist": the pre-pass tried to build the index
 * before the migration's `ADD COLUMN` had run, then fell back to a blocking
 * in-transaction build. Now the ADD COLUMN runs first (idempotently), the index
 * is built CONCURRENTLY and both statements are no-ops in the migration.
 *
 * Run: CHECKSTACK_IT=1 CHECKSTACK_IT_PG_URL=postgres://... bun test <this file>
 */
import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Pool, PoolClient } from "pg";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { buildPendingIndexesOnline } from "./online-index-builds";
import { runPluginMigrations } from "./run-plugin-migrations";

const BREAK = "--> statement-breakpoint";

interface MigrationFile {
  tag: string;
  when: number;
  sql: string;
}

const CREATE_TABLE: MigrationFile = {
  tag: "0000_create_notifications",
  when: 1000,
  sql: `CREATE TABLE "notifications" ("id" serial PRIMARY KEY NOT NULL, "user_id" text NOT NULL, "title" text);`,
};

/** The shape of notification-backend's 0014: ADD COLUMN + UNIQUE partial index. */
const ADD_COLUMN_AND_INDEX: MigrationFile = {
  tag: "0001_idempotency",
  when: 2000,
  sql: [
    `ALTER TABLE "notifications" ADD COLUMN "idempotency_key" text;`,
    `CREATE UNIQUE INDEX "notifications_user_idempotency_uq" ON "notifications" USING btree ("user_id","idempotency_key") WHERE idempotency_key IS NOT NULL;`,
  ].join(BREAK),
};

function writeFolder({ migrations }: { migrations: MigrationFile[] }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "online-idx-col-it-"));
  fs.mkdirSync(path.join(dir, "meta"));
  fs.writeFileSync(
    path.join(dir, "meta", "_journal.json"),
    JSON.stringify({
      version: "7",
      dialect: "postgresql",
      entries: migrations.map((m, idx) => ({
        idx,
        version: "7",
        when: m.when,
        tag: m.tag,
        breakpoints: true,
      })),
    }),
  );
  for (const m of migrations) {
    fs.writeFileSync(path.join(dir, `${m.tag}.sql`), m.sql);
  }
  return dir;
}

describe.skipIf(!isIntegrationEnabled())(
  "online index builds on a column the pending batch adds (real Postgres)",
  () => {
    const folders: string[] = [];
    const dbs: TestDb<Record<string, never>>[] = [];

    afterEach(async () => {
      for (const db of dbs.splice(0)) await db.dispose();
      for (const dir of folders.splice(0)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    /** A populated table at the first migration, like an existing install. */
    async function existingInstall({
      rows,
    }: {
      rows: number;
    }): Promise<TestDb<Record<string, never>>> {
      const folder = writeFolder({ migrations: [CREATE_TABLE] });
      folders.push(folder);
      const db = await withTestDb({ schema: {}, migrationsFolder: folder });
      dbs.push(db);
      await db.pool.query(
        `INSERT INTO "notifications" ("user_id", "title")
         SELECT 'user-' || (g % 50), 'row ' || g FROM generate_series(1, ${rows}) g`,
      );
      return db;
    }

    /** Records every statement the pinned migration client runs. */
    function recordingPool({
      pool,
      statements,
    }: {
      pool: Pool;
      statements: string[];
    }) {
      return {
        connect: async (): Promise<PoolClient> => {
          const client = await pool.connect();
          const original = client.query.bind(client) as (
            ...args: unknown[]
          ) => Promise<unknown>;
          (client as unknown as { query: unknown }).query = (
            ...args: unknown[]
          ) => {
            const first = args[0];
            statements.push(
              typeof first === "string"
                ? first
                : String((first as { text?: string }).text),
            );
            return original(...args);
          };
          return client;
        },
      };
    }

    async function migrate({
      db,
      migrations,
    }: {
      db: TestDb<Record<string, never>>;
      migrations: MigrationFile[];
    }) {
      const migrationsFolder = writeFolder({ migrations });
      folders.push(migrationsFolder);
      const statements: string[] = [];
      const infos: string[] = [];
      const warnings: string[] = [];
      const run = runPluginMigrations({
        // A pool of its own: the runner resets search_path to `public` on the
        // connection it hands back, which would break db.pool's unqualified
        // queries.
        pool: recordingPool({ pool: db.openPool().pool, statements }),
        migrationsFolder,
        migrationsSchema: db.schema,
        buildIndexesOnline: (args) =>
          buildPendingIndexesOnline({
            ...args,
            logger: {
              info: (message) => void infos.push(message),
              warn: (message) => void warnings.push(message),
            },
          }),
      });
      return { run, statements, infos, warnings };
    }

    async function indexState({
      db,
      name,
    }: {
      db: TestDb<Record<string, never>>;
      name: string;
    }): Promise<{ valid: boolean; unique: boolean } | undefined> {
      const result = await db.pool.query(
        `SELECT i.indisvalid AS valid, i.indisunique AS "unique"
           FROM pg_index i
           JOIN pg_class c ON c.oid = i.indexrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = $1 AND c.relname = $2`,
        [db.schema, name],
      );
      return result.rows[0];
    }

    async function appliedCount({
      db,
    }: {
      db: TestDb<Record<string, never>>;
    }): Promise<number> {
      const result = await db.pool.query(
        `SELECT count(*)::int AS n FROM "${db.schema}"."__drizzle_migrations"`,
      );
      return result.rows[0].n;
    }

    it("keeps the table readable and writable while a later migration fills a new column", async () => {
      const db = await existingInstall({ rows: 1000 });
      const { run } = await migrate({
        db,
        migrations: [
          CREATE_TABLE,
          {
            tag: "0001_subject",
            when: 2000,
            sql: `ALTER TABLE "notifications" ADD COLUMN "subject" text;`,
          },
          {
            tag: "0002_backfill",
            when: 3000,
            sql: [
              `ALTER TABLE "notifications" ADD COLUMN "system" text;`,
              `UPDATE "notifications" SET "system" = "user_id" WHERE "id" = 1;`,
              `SELECT pg_sleep(1.5);`,
              `CREATE INDEX "notifications_system_idx" ON "notifications" ("system");`,
            ].join(BREAK),
          },
        ],
      });
      let done = false;
      void run.finally(() => (done = true)).catch(() => {});
      let slowest = 0;
      while (!done) {
        const startedAt = Date.now();
        await db.pool.query(`INSERT INTO "notifications" ("user_id") VALUES ('writer')`);
        await db.pool.query(`SELECT count(*) FROM "notifications"`);
        slowest = Math.max(slowest, Date.now() - startedAt);
        await Bun.sleep(10);
      }
      await run;
      expect(slowest).toBeLessThan(1000);
      expect(await appliedCount({ db })).toBe(3);
    });

    it("continues after the migration that failed", async () => {
      const db = await existingInstall({ rows: 1 });
      const good = { tag: "0001_a", when: 2000, sql: `ALTER TABLE "notifications" ADD COLUMN "a" text;` };
      const second = { tag: "0002_b", when: 3000 };
      const failed = await migrate({
        db,
        migrations: [CREATE_TABLE, good, { ...second, sql: `SELECT missing_function();` }],
      });
      await expect(failed.run).rejects.toThrow();
      expect(await appliedCount({ db })).toBe(2);
      const fixed = await migrate({
        db,
        migrations: [CREATE_TABLE, good, { ...second, sql: `ALTER TABLE "notifications" ADD COLUMN "b" text;` }],
      });
      await fixed.run;
      expect(await appliedCount({ db })).toBe(3);
    });

    it("adds the column first and builds the UNIQUE index CONCURRENTLY, with no warning and writers never blocked", async () => {
      const db = await existingInstall({ rows: 400_000 });

      let migrationDone = false;
      let insertsDuringMigration = 0;
      const writer = (async () => {
        while (!migrationDone) {
          await db.pool.query(
            `INSERT INTO "notifications" ("user_id") VALUES ('writer')`,
          );
          if (!migrationDone) insertsDuringMigration += 1;
        }
      })();

      const { run, statements, infos, warnings } = await migrate({
        db,
        migrations: [CREATE_TABLE, ADD_COLUMN_AND_INDEX],
      });
      await run;
      migrationDone = true;
      await writer;

      expect(warnings).toEqual([]);
      expect(
        statements.some((s) =>
          s.includes(
            'CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "notifications_user_idempotency_uq"',
          ),
        ),
      ).toBe(true);
      expect(infos.some((m) => m.includes("Added column"))).toBe(true);
      expect(insertsDuringMigration).toBeGreaterThan(0);
      expect(
        await indexState({ db, name: "notifications_user_idempotency_uq" }),
      ).toEqual({ valid: true, unique: true });
      expect(await appliedCount({ db })).toBe(2);

      // The index enforces what it should.
      await db.pool.query(
        `INSERT INTO "notifications" ("user_id", "idempotency_key") VALUES ('u', 'k')`,
      );
      await expect(
        db.pool.query(
          `INSERT INTO "notifications" ("user_id", "idempotency_key") VALUES ('u', 'k')`,
        ),
      ).rejects.toThrow();

      // A later start with the same chain is a no-op.
      const again = await migrate({
        db,
        migrations: [CREATE_TABLE, ADD_COLUMN_AND_INDEX],
      });
      await again.run;
      expect(again.warnings).toEqual([]);
      expect(await appliedCount({ db })).toBe(2);
    }, 180_000);

    it("handles a column added by an EARLIER pending migration of the plugin", async () => {
      const db = await existingInstall({ rows: 2000 });
      const { run, statements, warnings } = await migrate({
        db,
        migrations: [
          CREATE_TABLE,
          {
            tag: "0001_add_key",
            when: 2000,
            sql: `ALTER TABLE "notifications" ADD COLUMN "source_key" text;`,
          },
          {
            tag: "0002_backfill_and_index",
            when: 3000,
            sql: [
              `UPDATE "notifications" SET "source_key" = 'k-' || "id" WHERE "id" % 2 = 0;`,
              `CREATE UNIQUE INDEX "notifications_source_key_uq" ON "notifications" USING btree ("user_id","source_key") WHERE source_key IS NOT NULL;`,
            ].join(BREAK),
          },
        ],
      });
      await run;
      expect(warnings).toEqual([]);
      // The backfill comes first: the UNIQUE index is created after it.
      expect(statements.some((s) => s.includes("CONCURRENTLY IF NOT EXISTS"))).toBe(
        false,
      );
      expect(
        await indexState({ db, name: "notifications_source_key_uq" }),
      ).toEqual({ valid: true, unique: true });
      const backfilled = await db.pool.query(
        `SELECT count(*)::int AS n FROM "notifications" WHERE "source_key" IS NOT NULL`,
      );
      expect(backfilled.rows[0].n).toBe(1000);
      expect(await appliedCount({ db })).toBe(3);
    }, 60_000);

    it("still falls back (and fails like before) for a UNIQUE index over duplicates on an added column, losing no data", async () => {
      const db = await existingInstall({ rows: 1000 });
      const { run, warnings } = await migrate({
        db,
        migrations: [
          CREATE_TABLE,
          {
            tag: "0001_dup",
            when: 2000,
            sql: [
              `ALTER TABLE "notifications" ADD COLUMN "kind" text DEFAULT 'same' NOT NULL;`,
              `CREATE UNIQUE INDEX "notifications_kind_uq" ON "notifications" USING btree ("kind");`,
            ].join(BREAK),
          },
        ],
      });
      await expect(run).rejects.toThrow();
      expect(
        warnings.some((w) => w.includes("duplicate rows are the usual cause")),
      ).toBe(true);
      expect(
        await indexState({ db, name: "notifications_kind_uq" }),
      ).toBeUndefined();
      expect(await appliedCount({ db })).toBe(1);
      const rows = await db.pool.query(
        `SELECT count(*)::int AS n FROM "notifications"`,
      );
      expect(rows.rows[0].n).toBe(1000);
    }, 60_000);
  },
);
