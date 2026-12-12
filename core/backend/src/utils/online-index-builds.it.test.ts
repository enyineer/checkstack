/**
 * Automatic online index builds, against a real Postgres (Testcontainers).
 *
 * Gated behind `CHECKSTACK_IT=1` and a reachable Docker daemon. Proves that
 * `runPluginMigrations` builds a pending plain `CREATE INDEX` on an existing
 * table with `CREATE INDEX CONCURRENTLY` (writers keep working), records the
 * migration as applied, recovers from an INVALID leftover index, falls back to
 * the transactional migration for a UNIQUE index over duplicates, and is safe
 * when several pods start at once.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { Pool, type PoolClient } from "pg";
import { runPluginMigrations } from "./run-plugin-migrations";

process.env.TESTCONTAINERS_RYUK_DISABLED = "true";

const BREAK = "--> statement-breakpoint";

interface MigrationFile {
  tag: string;
  when: number;
  sql: string;
}

const CREATE_TABLE: MigrationFile = {
  tag: "0000_create_items",
  when: 1000,
  sql: `CREATE TABLE "items" ("id" serial PRIMARY KEY NOT NULL, "val" integer NOT NULL, "label" text);`,
};

function writeFolder({ migrations }: { migrations: MigrationFile[] }): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "online-idx-it-"));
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

describe.skipIf(!process.env.CHECKSTACK_IT)(
  "online index builds (real Postgres)",
  () => {
    let container: Awaited<ReturnType<PostgreSqlContainer["start"]>>;
    let pool: Pool;
    const folders: string[] = [];

    beforeAll(async () => {
      container = await new PostgreSqlContainer("postgres:16-alpine").start();
      pool = new Pool({ connectionString: container.getConnectionUri() });
    }, 120_000);

    afterAll(async () => {
      await pool?.end();
      await container?.stop();
      for (const dir of folders) fs.rmSync(dir, { recursive: true, force: true });
    });

    function newSchema(): string {
      return `plugin_it_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
    }

    /** A pool wrapper that records every statement the pinned client runs. */
    function recordingPool({ statements }: { statements: string[] }) {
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

    async function migrateWith({
      schema,
      migrations,
      statements = [],
    }: {
      schema: string;
      migrations: MigrationFile[];
      statements?: string[];
    }): Promise<void> {
      const migrationsFolder = writeFolder({ migrations });
      folders.push(migrationsFolder);
      await runPluginMigrations({
        pool: recordingPool({ statements }),
        migrationsFolder,
        migrationsSchema: schema,
      });
    }

    async function appliedCount({ schema }: { schema: string }): Promise<number> {
      const result = await pool.query(
        `SELECT count(*)::int AS n FROM "${schema}"."__drizzle_migrations"`,
      );
      return result.rows[0].n;
    }

    async function indexState({
      schema,
      name,
    }: {
      schema: string;
      name: string;
    }): Promise<{ valid: boolean; unique: boolean } | undefined> {
      const result = await pool.query(
        `SELECT i.indisvalid AS valid, i.indisunique AS "unique"
           FROM pg_index i
           JOIN pg_class c ON c.oid = i.indexrelid
           JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = $1 AND c.relname = $2`,
        [schema, name],
      );
      return result.rows[0];
    }

    async function seedItems({
      schema,
      rows,
      distinct,
    }: {
      schema: string;
      rows: number;
      distinct: boolean;
    }): Promise<void> {
      await pool.query(
        `INSERT INTO "${schema}"."items" ("val", "label")
         SELECT ${distinct ? "g" : "g % 10"}, 'row ' || g FROM generate_series(1, ${rows}) g`,
      );
    }

    it("builds the index CONCURRENTLY on an existing table without blocking writers, then records the migration", async () => {
      const schema = newSchema();
      await migrateWith({ schema, migrations: [CREATE_TABLE] });
      await seedItems({ schema, rows: 600_000, distinct: true });

      const addIndex: MigrationFile = {
        tag: "0001_items_val_idx",
        when: 2000,
        sql: `CREATE INDEX "items_val_idx" ON "items" USING btree ("val");`,
      };

      // Fire inserts from a second connection while the migration runs; with a
      // blocking build none of them could complete before it finishes.
      let migrationDone = false;
      let insertsDuringBuild = 0;
      const writer = (async () => {
        while (!migrationDone) {
          await pool.query(
            `INSERT INTO "${schema}"."items" ("val") VALUES (-1)`,
          );
          if (!migrationDone) insertsDuringBuild += 1;
        }
      })();

      const statements: string[] = [];
      await migrateWith({
        schema,
        migrations: [CREATE_TABLE, addIndex],
        statements,
      });
      migrationDone = true;
      await writer;

      expect(
        statements.some((s) =>
          s.includes(
            'CREATE INDEX CONCURRENTLY IF NOT EXISTS "items_val_idx"',
          ),
        ),
      ).toBe(true);
      expect(insertsDuringBuild).toBeGreaterThan(0);
      expect(await indexState({ schema, name: "items_val_idx" })).toEqual({
        valid: true,
        unique: false,
      });
      expect(await appliedCount({ schema })).toBe(2);

      // A later start with the same chain is a no-op.
      await migrateWith({ schema, migrations: [CREATE_TABLE, addIndex] });
      expect(await appliedCount({ schema })).toBe(2);
    }, 120_000);

    it("does not use CONCURRENTLY for an index on a table created by the same pending batch", async () => {
      const schema = newSchema();
      const statements: string[] = [];
      await migrateWith({
        schema,
        statements,
        migrations: [
          CREATE_TABLE,
          {
            tag: "0001_idx",
            when: 2000,
            sql: `CREATE INDEX "items_val_idx" ON "items" ("val");`,
          },
        ],
      });
      expect(statements.some((s) => s.includes("CONCURRENTLY"))).toBe(false);
      expect(await indexState({ schema, name: "items_val_idx" })).toEqual({
        valid: true,
        unique: false,
      });
      expect(await appliedCount({ schema })).toBe(2);
    }, 60_000);

    it("drops an INVALID leftover index from an interrupted attempt and rebuilds it", async () => {
      const schema = newSchema();
      await migrateWith({ schema, migrations: [CREATE_TABLE] });
      await seedItems({ schema, rows: 1000, distinct: false });

      // A failed concurrent UNIQUE build leaves an INVALID index behind.
      await expect(
        pool.query(
          `CREATE UNIQUE INDEX CONCURRENTLY "items_val_idx" ON "${schema}"."items" ("val")`,
        ),
      ).rejects.toThrow();
      expect(await indexState({ schema, name: "items_val_idx" })).toEqual({
        valid: false,
        unique: true,
      });

      await migrateWith({
        schema,
        migrations: [
          CREATE_TABLE,
          {
            tag: "0001_idx",
            when: 2000,
            sql: `CREATE INDEX "items_val_idx" ON "items" ("val");`,
          },
        ],
      });

      expect(await indexState({ schema, name: "items_val_idx" })).toEqual({
        valid: true,
        unique: false,
      });
      expect(await appliedCount({ schema })).toBe(2);
    }, 60_000);

    it("builds a UNIQUE index online when the data allows it", async () => {
      const schema = newSchema();
      await migrateWith({ schema, migrations: [CREATE_TABLE] });
      await seedItems({ schema, rows: 1000, distinct: true });
      const statements: string[] = [];
      await migrateWith({
        schema,
        statements,
        migrations: [
          CREATE_TABLE,
          {
            tag: "0001_uq",
            when: 2000,
            sql: `CREATE UNIQUE INDEX "items_val_uq" ON "items" ("val");`,
          },
        ],
      });
      expect(
        statements.some((s) => s.includes("CREATE UNIQUE INDEX CONCURRENTLY")),
      ).toBe(true);
      expect(await indexState({ schema, name: "items_val_uq" })).toEqual({
        valid: true,
        unique: true,
      });
    }, 60_000);

    it("falls back to the migration for a UNIQUE index over duplicates, leaves no invalid index and loses no data", async () => {
      const schema = newSchema();
      await migrateWith({ schema, migrations: [CREATE_TABLE] });
      await seedItems({ schema, rows: 1000, distinct: false });

      await expect(
        migrateWith({
          schema,
          migrations: [
            CREATE_TABLE,
            {
              tag: "0001_uq",
              when: 2000,
              sql: `CREATE UNIQUE INDEX "items_val_uq" ON "items" ("val");`,
            },
          ],
        }),
      ).rejects.toThrow();

      // The transactional migration rolled back: nothing applied, no leftover
      // invalid index, every row still there.
      expect(await indexState({ schema, name: "items_val_uq" })).toBeUndefined();
      expect(await appliedCount({ schema })).toBe(1);
      const rows = await pool.query(
        `SELECT count(*)::int AS n FROM "${schema}"."items"`,
      );
      expect(rows.rows[0].n).toBe(1000);
    }, 60_000);

    it("is safe when several pods migrate at once", async () => {
      const schema = newSchema();
      await migrateWith({ schema, migrations: [CREATE_TABLE] });
      await seedItems({ schema, rows: 5000, distinct: true });

      const chain = [
        CREATE_TABLE,
        {
          tag: "0001_idx",
          when: 2000,
          sql: `CREATE INDEX "items_val_idx" ON "items" ("val");${BREAK}\nCREATE INDEX "items_label_idx" ON "items" ("label");`,
        },
      ];
      const statementsPerPod = [[], [], []] as string[][];
      await Promise.all(
        statementsPerPod.map((statements) =>
          migrateWith({ schema, migrations: chain, statements }),
        ),
      );

      // Exactly one pod built the indexes; the others found nothing pending.
      const builders = statementsPerPod.filter((statements) =>
        statements.some((s) => s.includes("CONCURRENTLY IF NOT EXISTS")),
      );
      expect(builders).toHaveLength(1);
      expect(await appliedCount({ schema })).toBe(2);
      expect((await indexState({ schema, name: "items_val_idx" }))?.valid).toBe(
        true,
      );
      expect(
        (await indexState({ schema, name: "items_label_idx" }))?.valid,
      ).toBe(true);
    }, 120_000);
  },
);
