import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import {
  buildPendingIndexesOnline,
  parseCreateIndex,
  readPendingMigrations,
  rewriteCreateIndex,
  selectOnlineIndexCandidates,
} from "./online-index-builds";

const BREAK = "--> statement-breakpoint";

describe("parseCreateIndex", () => {
  it("parses a plain drizzle-generated index", () => {
    expect(
      parseCreateIndex({
        statement:
          'CREATE INDEX "health_check_runs_system_time_idx" ON "health_check_runs" USING btree ("system_id","timestamp");',
      }),
    ).toEqual({
      indexName: "health_check_runs_system_time_idx",
      tableSchema: undefined,
      tableName: "health_check_runs",
      unique: false,
      concurrently: false,
      ifNotExists: false,
    });
  });

  it("parses UNIQUE, schema-qualified tables and unquoted names", () => {
    expect(
      parseCreateIndex({
        statement: 'create unique index Foo_Idx on "plugin_x"."T" ("a");',
      }),
    ).toMatchObject({
      indexName: "foo_idx",
      tableSchema: "plugin_x",
      tableName: "T",
      unique: true,
    });
  });

  it("keeps quoted identifiers verbatim, including escaped quotes", () => {
    expect(
      parseCreateIndex({
        statement: 'CREATE INDEX "My ""Idx""" ON "My Table" ("a");',
      }),
    ).toMatchObject({ indexName: 'My "Idx"', tableName: "My Table" });
  });

  it("recognises IF NOT EXISTS and CONCURRENTLY", () => {
    expect(
      parseCreateIndex({
        statement: 'CREATE INDEX IF NOT EXISTS "i" ON "t" ("a");',
      }),
    ).toMatchObject({ ifNotExists: true, concurrently: false });
    expect(
      parseCreateIndex({
        statement: 'CREATE INDEX CONCURRENTLY "i" ON "t" ("a");',
      }),
    ).toMatchObject({ concurrently: true });
  });

  it("ignores everything that is not CREATE INDEX", () => {
    expect(
      parseCreateIndex({ statement: 'CREATE TABLE "t" ("id" text);' }),
    ).toBeUndefined();
    expect(parseCreateIndex({ statement: 'DROP INDEX "i";' })).toBeUndefined();
    expect(
      parseCreateIndex({
        statement: 'ALTER TABLE "t" ADD CONSTRAINT "c" UNIQUE ("a");',
      }),
    ).toBeUndefined();
  });

  it("tolerates leading whitespace and comment lines", () => {
    expect(
      parseCreateIndex({
        statement: '\n-- why\nCREATE INDEX "i" ON "t" ("a");\n',
      }),
    ).toMatchObject({ indexName: "i" });
  });
});

describe("rewriteCreateIndex", () => {
  const statement =
    'CREATE UNIQUE INDEX "i" ON "plugin_x"."t" USING btree ("a") WHERE "a" > 0;';

  it("builds the concurrent form and keeps the definition", () => {
    expect(rewriteCreateIndex({ statement, mode: "concurrently" })).toBe(
      'CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "i" ON "plugin_x"."t" USING btree ("a") WHERE "a" > 0;',
    );
  });

  it("builds the idempotent form", () => {
    expect(rewriteCreateIndex({ statement, mode: "if-not-exists" })).toBe(
      'CREATE UNIQUE INDEX IF NOT EXISTS "i" ON "plugin_x"."t" USING btree ("a") WHERE "a" > 0;',
    );
  });

  it("does not double an existing IF NOT EXISTS and keeps surrounding whitespace", () => {
    expect(
      rewriteCreateIndex({
        statement: '\nCREATE INDEX IF NOT EXISTS "i" ON "t" ("a");\n',
        mode: "concurrently",
      }),
    ).toBe('\nCREATE INDEX CONCURRENTLY IF NOT EXISTS "i" ON "t" ("a");\n');
  });
});

describe("selectOnlineIndexCandidates", () => {
  it("selects indexes on tables that are not created in the same batch", () => {
    const candidates = selectOnlineIndexCandidates({
      defaultSchema: "plugin_x",
      migrations: [
        {
          tag: "0001_a",
          statements: [
            'CREATE TABLE "new_table" ("id" text);\n',
            'CREATE INDEX "new_idx" ON "new_table" ("id");',
          ],
        },
        {
          tag: "0002_b",
          statements: [
            'CREATE INDEX "old_idx" ON "old_table" ("a");\n',
            'CREATE UNIQUE INDEX "old_uq" ON "old_table" ("b");',
            'CREATE INDEX CONCURRENTLY "already" ON "old_table" ("c");',
            'DROP INDEX "gone";',
          ],
        },
      ],
    });
    expect(candidates.map((c) => c.indexName)).toEqual(["old_idx", "old_uq"]);
    expect(candidates[1]).toMatchObject({
      unique: true,
      tag: "0002_b",
      statementIndex: 1,
      tableSchema: "plugin_x",
    });
  });

  it("treats a table created in a LATER pending migration as new too", () => {
    const candidates = selectOnlineIndexCandidates({
      defaultSchema: "plugin_x",
      migrations: [
        { tag: "0001", statements: ['CREATE INDEX "i" ON "t" ("a");'] },
        {
          tag: "0002",
          statements: ['CREATE TABLE IF NOT EXISTS "t" ("a" int);'],
        },
      ],
    });
    expect(candidates).toEqual([]);
  });

  it("matches schema-qualified created tables and ignores a repeated index name", () => {
    const candidates = selectOnlineIndexCandidates({
      defaultSchema: "plugin_x",
      migrations: [
        {
          tag: "0001",
          statements: [
            'CREATE TABLE "plugin_x"."t" ("a" int);',
            'CREATE INDEX "on_t" ON "t" ("a");',
            'CREATE INDEX "dup" ON "o" ("a");',
          ],
        },
        { tag: "0002", statements: ['CREATE INDEX "dup" ON "o" ("b");'] },
      ],
    });
    expect(candidates.map((c) => `${c.tag}:${c.indexName}`)).toEqual([
      "0001:dup",
    ]);
  });
});

describe("pending detection and rewrite on a folder", () => {
  const created: string[] = [];
  afterEach(() => {
    for (const dir of created.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeFolder(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "online-idx-"));
    created.push(dir);
    fs.mkdirSync(path.join(dir, "meta"));
    fs.writeFileSync(
      path.join(dir, "meta", "_journal.json"),
      JSON.stringify({
        version: "7",
        dialect: "postgresql",
        entries: [
          { idx: 0, version: "7", when: 1000, tag: "0000_a", breakpoints: true },
          { idx: 1, version: "7", when: 2000, tag: "0001_b", breakpoints: true },
        ],
      }),
    );
    fs.writeFileSync(path.join(dir, "0000_a.sql"), 'CREATE TABLE "t" ("a" int);');
    fs.writeFileSync(
      path.join(dir, "0001_b.sql"),
      `CREATE INDEX "t_a_idx" ON "t" ("a");${BREAK}\nCREATE INDEX "other" ON "t" ("a");`,
    );
    return dir;
  }

  /** A scripted pg client answering the queries the builder issues. */
  function fakeClient({
    lastCreatedAt,
    existingTables,
    failBuild,
  }: {
    lastCreatedAt?: number;
    existingTables: string[];
    failBuild?: boolean;
  }) {
    const queries: string[] = [];
    let builtOnce = false;
    return {
      queries,
      client: {
        query: async (text: string, params?: unknown[]) => {
          queries.push(text);
          if (text.includes("to_regclass")) {
            const name = String(params?.[0]);
            if (name.endsWith('"__drizzle_migrations"')) {
              return { rows: [{ present: lastCreatedAt !== undefined }] };
            }
            return { rows: [{ present: existingTables.includes(name) }] };
          }
          if (text.includes('"plugin_x"."__drizzle_migrations"')) {
            return { rows: [{ created_at: String(lastCreatedAt) }] };
          }
          if (text.includes("pg_index")) {
            return { rows: builtOnce ? [{ indisvalid: true }] : [] };
          }
          if (text.includes("CREATE") && text.includes("CONCURRENTLY IF NOT EXISTS")) {
            if (failBuild) throw new Error("could not create unique index");
            builtOnce = true;
          }
          return { rows: [] };
        },
      },
    };
  }

  const logger = { info: () => {}, warn: () => {} };

  it("treats everything as pending without a migrations table and respects the latest created_at", async () => {
    const dir = makeFolder();
    const fresh = fakeClient({ existingTables: [] });
    expect(
      (
        await readPendingMigrations({
          client: fresh.client as never,
          schema: "plugin_x",
          migrationsFolder: dir,
        })
      ).map((m) => m.tag),
    ).toEqual(["0000_a", "0001_b"]);

    const applied = fakeClient({ lastCreatedAt: 1000, existingTables: [] });
    expect(
      (
        await readPendingMigrations({
          client: applied.client as never,
          schema: "plugin_x",
          migrationsFolder: dir,
        })
      ).map((m) => m.tag),
    ).toEqual(["0001_b"]);
  });

  it("builds online and rewrites only the built statements in the copy", async () => {
    const dir = makeFolder();
    const { client, queries } = fakeClient({
      lastCreatedAt: 1000,
      existingTables: ['"plugin_x"."t"'],
    });
    const built = await buildPendingIndexesOnline({
      client: client as never,
      schema: "plugin_x",
      migrationsFolder: dir,
      logger,
    });
    expect(built).toEqual(["t_a_idx", "other"]);
    expect(
      queries
        .filter((q) => q.includes("CONCURRENTLY IF NOT EXISTS"))
        .map((q) => q.trim()),
    ).toEqual([
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS "t_a_idx" ON "t" ("a");',
      'CREATE INDEX CONCURRENTLY IF NOT EXISTS "other" ON "t" ("a");',
    ]);
    expect(fs.readFileSync(path.join(dir, "0001_b.sql"), "utf8")).toBe(
      `CREATE INDEX IF NOT EXISTS "t_a_idx" ON "t" ("a");${BREAK}\nCREATE INDEX IF NOT EXISTS "other" ON "t" ("a");`,
    );
    expect(fs.readFileSync(path.join(dir, "0000_a.sql"), "utf8")).toBe(
      'CREATE TABLE "t" ("a" int);',
    );
  });

  it("leaves the migration alone when the table is created by the pending batch (fresh database)", async () => {
    const dir = makeFolder();
    const { client, queries } = fakeClient({ existingTables: [] });
    const before = fs.readFileSync(path.join(dir, "0001_b.sql"), "utf8");
    expect(
      await buildPendingIndexesOnline({
        client: client as never,
        schema: "plugin_x",
        migrationsFolder: dir,
        logger,
      }),
    ).toEqual([]);
    expect(queries.some((q) => q.includes("CONCURRENTLY"))).toBe(false);
    expect(fs.readFileSync(path.join(dir, "0001_b.sql"), "utf8")).toBe(before);
  });

  it("falls back to the migration (no rewrite) and warns when the online build fails", async () => {
    const dir = makeFolder();
    const warnings: string[] = [];
    const { client } = fakeClient({
      lastCreatedAt: 1000,
      existingTables: ['"plugin_x"."t"'],
      failBuild: true,
    });
    const before = fs.readFileSync(path.join(dir, "0001_b.sql"), "utf8");
    expect(
      await buildPendingIndexesOnline({
        client: client as never,
        schema: "plugin_x",
        migrationsFolder: dir,
        logger: { info: () => {}, warn: (m) => warnings.push(m) },
      }),
    ).toEqual([]);
    expect(
      warnings.some((w) => w.includes("will build it in its transaction")),
    ).toBe(true);
    expect(fs.readFileSync(path.join(dir, "0001_b.sql"), "utf8")).toBe(before);
  });

  it("drizzle derives pending state from the journal `when`, never from the file hash", () => {
    const dir = makeFolder();
    const before = readMigrationFiles({ migrationsFolder: dir });
    fs.writeFileSync(
      path.join(dir, "0001_b.sql"),
      'CREATE INDEX IF NOT EXISTS "t_a_idx" ON "t" ("a");',
    );
    const after = readMigrationFiles({ migrationsFolder: dir });
    // `folderMillis` (the journal's `when`) is what the migrator compares with
    // the latest applied `created_at`; a rewrite does not change it.
    expect(after.map((m) => m.folderMillis)).toEqual(
      before.map((m) => m.folderMillis),
    );
    expect(after[1].hash).not.toBe(before[1].hash);
  });
});
