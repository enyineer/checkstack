import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import {
  buildPendingIndexesOnline,
  mentionedIdentifiers,
  parseAddColumn,
  parseCreateIndex,
  readPendingMigrations,
  rewriteAddColumnIfNotExists,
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

  it("recognizes IF NOT EXISTS and CONCURRENTLY", () => {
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

describe("ADD COLUMN analysis", () => {
  it("parses a single-action drizzle ADD COLUMN and rejects other statements", () => {
    expect(
      parseAddColumn({
        statement:
          'ALTER TABLE "notifications" ADD COLUMN "idempotency_key" text;',
      }),
    ).toEqual({
      tableSchema: undefined,
      tableName: "notifications",
      columnName: "idempotency_key",
    });
    expect(
      parseAddColumn({
        statement:
          'ALTER TABLE "t" ADD COLUMN "amount" numeric(10, 2) DEFAULT \'{a,b}\' NOT NULL;',
      }),
    ).toMatchObject({ columnName: "amount" });
    // Several actions in one statement: not ours to split.
    expect(
      parseAddColumn({
        statement: 'ALTER TABLE "t" ADD COLUMN "a" int, ADD COLUMN "b" int;',
      }),
    ).toBeUndefined();
    expect(
      parseAddColumn({
        statement: 'ALTER TABLE "t" ADD CONSTRAINT "c" UNIQUE ("a");',
      }),
    ).toBeUndefined();
    expect(
      parseAddColumn({ statement: 'ALTER TABLE "t" DROP COLUMN "a";' }),
    ).toBeUndefined();
  });

  it("rewrites an ADD COLUMN to IF NOT EXISTS exactly once", () => {
    expect(
      rewriteAddColumnIfNotExists({
        statement: '\nALTER TABLE "t" ADD COLUMN "a" text;',
      }),
    ).toBe('\nALTER TABLE "t" ADD COLUMN IF NOT EXISTS "a" text;');
    expect(
      rewriteAddColumnIfNotExists({
        statement: 'ALTER TABLE "t" ADD COLUMN IF NOT EXISTS "a" text;',
      }),
    ).toBe('ALTER TABLE "t" ADD COLUMN IF NOT EXISTS "a" text;');
  });

  it("collects identifiers but not string literals", () => {
    const found = mentionedIdentifiers({
      sql: ` USING btree ("user_id","Key") WHERE idempotency_key IS NOT NULL AND kind <> 'other_col'`,
    });
    for (const name of ["user_id", "Key", "idempotency_key", "kind"]) {
      expect(found.has(name)).toBe(true);
    }
    expect(found.has("other_col")).toBe(false);
  });
});

describe("selectOnlineIndexCandidates with columns the batch adds", () => {
  it("attaches the ADD COLUMN of the same migration (the notifications 0014 shape)", () => {
    const candidates = selectOnlineIndexCandidates({
      defaultSchema: "plugin_notification",
      migrations: [
        {
          tag: "0014_lively_stephen_strange",
          statements: [
            'ALTER TABLE "notification_follows" ADD COLUMN "environment_ids" text[];',
            'ALTER TABLE "notification_follows" ADD COLUMN "include_unscoped" boolean DEFAULT true NOT NULL;',
            'ALTER TABLE "notifications" ADD COLUMN "idempotency_key" text;',
            'CREATE UNIQUE INDEX "notifications_user_idempotency_uq" ON "notifications" USING btree ("user_id","idempotency_key") WHERE idempotency_key IS NOT NULL;',
          ],
        },
      ],
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      indexName: "notifications_user_idempotency_uq",
      tableName: "notifications",
      addColumns: [
        {
          tag: "0014_lively_stephen_strange",
          statementIndex: 2,
          columnName: "idempotency_key",
          idempotentSql:
            'ALTER TABLE "notifications" ADD COLUMN IF NOT EXISTS "idempotency_key" text;',
        },
      ],
    });
  });

  it("attaches an ADD COLUMN from an EARLIER pending migration of the plugin", () => {
    const candidates = selectOnlineIndexCandidates({
      defaultSchema: "plugin_incident",
      migrations: [
        {
          tag: "0009_a",
          statements: [
            'ALTER TABLE "incident_updates" ADD COLUMN "source_key" text;',
          ],
        },
        {
          tag: "0010_b",
          statements: [
            'CREATE UNIQUE INDEX "incident_updates_source_key_uq" ON "incident_updates" USING btree ("incident_id","source_key") WHERE source_key IS NOT NULL;',
          ],
        },
      ],
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].addColumns).toEqual([
      expect.objectContaining({
        tag: "0009_a",
        statementIndex: 0,
        columnName: "source_key",
      }),
    ]);
  });

  it("needs no ADD COLUMN for an index on existing columns and ignores unrelated added columns", () => {
    const candidates = selectOnlineIndexCandidates({
      defaultSchema: "plugin_x",
      migrations: [
        {
          tag: "0001",
          statements: [
            'ALTER TABLE "t" ADD COLUMN "unrelated" text;',
            'ALTER TABLE "other" ADD COLUMN "a" text;',
            'CREATE INDEX "t_a_idx" ON "t" ("a");',
          ],
        },
      ],
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].addColumns).toEqual([]);
  });

  it("keeps an ADD COLUMN followed by a backfill and an ALTER COLUMN", () => {
    const candidates = selectOnlineIndexCandidates({
      defaultSchema: "plugin_x",
      migrations: [
        {
          tag: "0001",
          statements: [
            'ALTER TABLE "t" ADD COLUMN "k" text;',
            'UPDATE "t" SET "k" = "id"::text;',
            'ALTER TABLE "t" ALTER COLUMN "k" SET NOT NULL;',
            'CREATE INDEX "t_k_idx" ON "t" ("k");',
          ],
        },
      ],
    });
    expect(
      candidates.map((c) => c.addColumns.map((a) => a.columnName)),
    ).toEqual([["k"]]);
  });

  it("keeps a UNIQUE index for after a pending write to its table", () => {
    const afterWrite = (statements: string[]) =>
      selectOnlineIndexCandidates({
        defaultSchema: "plugin_x",
        migrations: [{ tag: "0001", statements }],
      }).map((candidate) => candidate.afterPendingWrite);
    const unique = 'CREATE UNIQUE INDEX "t_k_uq" ON "t" ("k");';

    for (const write of [
      '-- why\nUPDATE "t" AS x SET "k" = 1;',
      'WITH d AS (SELECT 1) DELETE FROM "t";',
      "DO $$ BEGIN EXECUTE 'UPDATE t SET k = 1'; END $$;",
    ]) {
      expect(afterWrite([write, unique])).toEqual([true]);
    }
    for (const other of [
      'UPDATE "t_other" SET "k" = 1;',
      '-- UPDATE "t"\nSELECT 1;',
      'ALTER TABLE "t" ADD CONSTRAINT "fk" FOREIGN KEY ("k") REFERENCES "u" ON DELETE cascade ON UPDATE no action;',
    ]) {
      expect(afterWrite([other, unique])).toEqual([false]);
    }
    // A write after the index sees it anyway, and a plain index never refuses one.
    expect(afterWrite([unique, 'UPDATE "t" SET "k" = 1;'])).toEqual([false]);
    expect(
      afterWrite(['UPDATE "t" SET "k" = 1;', 'CREATE INDEX "i" ON "t" ("k");']),
    ).toEqual([false]);
  });

  it("tells an index the batch replaces from one it creates", () => {
    const replaces = (statements: string[]) =>
      selectOnlineIndexCandidates({
        defaultSchema: "plugin_x",
        migrations: [{ tag: "0001", statements }],
      }).map((candidate) => candidate.replacesExisting);
    const create = 'CREATE UNIQUE INDEX "t_k_uq" ON "t" (lower("k"));';

    for (const removal of [
      '-- why\nDROP INDEX "t_k_uq";',
      "DROP INDEX IF EXISTS plugin_x.t_k_uq;",
      'ALTER INDEX "t_k_uq" RENAME TO "t_k_uq_old";',
      "DO $$ BEGIN EXECUTE 'DROP INDEX t_k_uq'; END $$;",
    ]) {
      expect(replaces([removal, create])).toEqual([true]);
    }
    for (const other of [
      'DROP INDEX "t_k_uq2";',
      '-- DROP INDEX "t_k_uq"\nSELECT 1;',
    ]) {
      expect(replaces([other, create])).toEqual([false]);
    }
    expect(replaces([create, 'DROP INDEX "t_k_uq";'])).toEqual([false]);
  });

  it("leaves the index to the migration when the column is dropped, renamed or added twice before it", () => {
    for (const statements of [
      [
        'ALTER TABLE "t" DROP COLUMN "k";',
        'ALTER TABLE "t" ADD COLUMN "k" text;',
        'CREATE INDEX "t_k_idx" ON "t" ("k");',
      ],
      [
        'ALTER TABLE "t" RENAME COLUMN "k" TO "k_old";',
        'ALTER TABLE "t" ADD COLUMN "k" text;',
        'CREATE INDEX "t_k_idx" ON "t" ("k");',
      ],
      [
        'ALTER TABLE "t" ADD COLUMN "k" text;',
        'ALTER TABLE "t" ADD COLUMN "k" int;',
        'CREATE INDEX "t_k_idx" ON "t" ("k");',
      ],
    ]) {
      expect(
        selectOnlineIndexCandidates({
          defaultSchema: "plugin_x",
          migrations: [{ tag: "0001", statements }],
        }),
      ).toEqual([]);
    }
  });
});

describe("buildPendingIndexesOnline with a column the batch adds", () => {
  const created: string[] = [];
  afterEach(() => {
    for (const dir of created.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  const MIGRATION = [
    'ALTER TABLE "t" ADD COLUMN "k" text;',
    '\nCREATE UNIQUE INDEX "t_k_uq" ON "t" USING btree ("a","k") WHERE k IS NOT NULL;',
  ].join(BREAK);

  function makeFolder({ migration = MIGRATION }: { migration?: string } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "online-idx-col-"));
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
    fs.writeFileSync(
      path.join(dir, "0000_a.sql"),
      'CREATE TABLE "t" ("a" int);',
    );
    fs.writeFileSync(path.join(dir, "0001_b.sql"), migration);
    return dir;
  }

  /** Simulates Postgres: the index build needs the column to exist. */
  function fakeClient({ failAddColumn }: { failAddColumn?: boolean } = {}) {
    const queries: string[] = [];
    let columnExists = false;
    let built = false;
    return {
      queries,
      client: {
        query: async (text: string, params?: unknown[]) => {
          queries.push(text);
          if (text.includes("to_regclass")) {
            const name = String(params?.[0]);
            return {
              rows: [
                {
                  present:
                    name.endsWith('"__drizzle_migrations"') ||
                    name === '"plugin_x"."t"',
                },
              ],
            };
          }
          if (text.includes('"plugin_x"."__drizzle_migrations"')) {
            return { rows: [{ created_at: "1000" }] };
          }
          if (text.includes("pg_index")) {
            return { rows: built ? [{ indisvalid: true }] : [] };
          }
          if (text.includes("ADD COLUMN")) {
            if (failAddColumn) {
              throw Object.assign(new Error('type "k_kind" does not exist'), {
                code: "42704",
              });
            }
            columnExists = true;
          }
          if (text.includes("CONCURRENTLY IF NOT EXISTS")) {
            if (!columnExists) {
              throw Object.assign(new Error('column "k" does not exist'), {
                code: "42703",
              });
            }
            built = true;
          }
          return { rows: [] };
        },
      },
    };
  }

  function recordingLogger() {
    const infos: string[] = [];
    const warnings: string[] = [];
    return {
      infos,
      warnings,
      logger: {
        info: (message: string) => void infos.push(message),
        warn: (message: string) => void warnings.push(message),
      },
    };
  }

  it("adds the column first, builds the index online and rewrites both statements", async () => {
    const dir = makeFolder();
    const { client, queries } = fakeClient();
    const { logger, warnings } = recordingLogger();
    const built = await buildPendingIndexesOnline({
      client: client as never,
      schema: "plugin_x",
      migrationsFolder: dir,
      logger,
    });
    expect(built).toEqual(["t_k_uq"]);
    expect(warnings).toEqual([]);
    const addAt = queries.findIndex((q) => q.includes("ADD COLUMN"));
    const buildAt = queries.findIndex((q) =>
      q.includes("CONCURRENTLY IF NOT EXISTS"),
    );
    expect(addAt).toBeGreaterThanOrEqual(0);
    expect(addAt).toBeLessThan(buildAt);
    expect(queries[addAt]).toBe(
      'ALTER TABLE "t" ADD COLUMN IF NOT EXISTS "k" text;',
    );
    expect(fs.readFileSync(path.join(dir, "0001_b.sql"), "utf8")).toBe(
      [
        'ALTER TABLE "t" ADD COLUMN IF NOT EXISTS "k" text;',
        '\nCREATE UNIQUE INDEX IF NOT EXISTS "t_k_uq" ON "t" USING btree ("a","k") WHERE k IS NOT NULL;',
      ].join(BREAK),
    );
  });

  it("leaves both statements to the migration, without a warning, when the column cannot be added early", async () => {
    const dir = makeFolder();
    const { client, queries } = fakeClient({ failAddColumn: true });
    const { logger, warnings, infos } = recordingLogger();
    const built = await buildPendingIndexesOnline({
      client: client as never,
      schema: "plugin_x",
      migrationsFolder: dir,
      logger,
    });
    expect(built).toEqual([]);
    expect(warnings).toEqual([]);
    expect(
      queries.some((q) => q.includes("CONCURRENTLY IF NOT EXISTS")),
    ).toBe(false);
    expect(infos.some((m) => m.includes("cannot be added ahead"))).toBe(true);
    expect(fs.readFileSync(path.join(dir, "0001_b.sql"), "utf8")).toBe(
      MIGRATION,
    );
  });

  it("logs a missing dependency of an online build at info, not as a failed build", async () => {
    // A multi-action ADD COLUMN is not analyzed, so the build meets a missing column.
    const dir = makeFolder({
      migration: [
        'ALTER TABLE "t" ADD COLUMN "k" text, ADD COLUMN "z" int;',
        'CREATE INDEX "t_k_idx" ON "t" ("k");',
      ].join(BREAK),
    });
    const { client } = fakeClient();
    const { logger, warnings, infos } = recordingLogger();
    expect(
      await buildPendingIndexesOnline({
        client: client as never,
        schema: "plugin_x",
        migrationsFolder: dir,
        logger,
      }),
    ).toEqual([]);
    expect(warnings).toEqual([]);
    expect(
      infos.some((m) =>
        m.includes("depends on an object the pending migrations create first"),
      ),
    ).toBe(true);
  });
});
