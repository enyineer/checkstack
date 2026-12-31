/**
 * Integration test (real Postgres): a built-in plugin and an installed one with
 * the same id. Gated behind `CHECKSTACK_IT=1`; connection from
 * `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dropTestDatabase, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import {
  asideSchemaName,
  displaceForeignData,
  reclaimDisplacedData,
  type DisplacedPlugin,
} from "./displaced-plugin-data";
import { runPluginMigrations } from "./run-plugin-migrations";

const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";
const SCHEMA = "plugin_nats";
const FOREIGN = [5000];

describe("asideSchemaName", () => {
  it("is a valid name of its own per package", () => {
    expect(asideSchemaName({ schema: SCHEMA, packageName: "@acme/Nats-Backend" })).toBe(
      "plugin_nats__acme_nats_backend",
    );
    expect(
      asideSchemaName({ schema: `plugin_${"a".repeat(56)}`, packageName: `@x/${"b".repeat(80)}` })
        .length,
    ).toBe(63);
  });
});

describe.skipIf(!isIntegrationEnabled())("displaced plugin data (real Postgres)", () => {
  const databaseName = `displaced_${process.pid}`;
  let admin: Pool;
  let pool: Pool;
  let folder: string;
  let displaced: DisplacedPlugin[];

  /** Write a migrations folder; `when` identifies each migration. */
  const migrations = (entries: Array<{ when: number; sql: string }>) => {
    const dir = fs.mkdtempSync(path.join(folder, "m-"));
    fs.mkdirSync(path.join(dir, "meta"));
    fs.writeFileSync(
      path.join(dir, "meta", "_journal.json"),
      JSON.stringify({
        version: "7",
        dialect: "postgresql",
        entries: entries.map(({ when }, idx) => ({
          idx, version: "7", when, tag: `t${when}`, breakpoints: true,
        })),
      }),
    );
    for (const { when, sql } of entries) fs.writeFileSync(path.join(dir, `t${when}.sql`), sql);
    return dir;
  };

  const migrateBuiltin = (entries: Array<{ when: number; sql: string }>) =>
    runPluginMigrations({
      pool,
      migrationsFolder: migrations(entries),
      migrationsSchema: SCHEMA,
      settleOwnership: async (args) => {
        displaced = await displaceForeignData({
          ...args,
          pluginId: "nats",
          readPackageMigrations: async () => FOREIGN,
        });
      },
    });
  const migrateInstalled = () =>
    runPluginMigrations({
      pool,
      migrationsFolder: migrations([
        { when: FOREIGN[0]!, sql: 'CREATE TABLE "subjects" ("id" text PRIMARY KEY);' },
      ]),
      migrationsSchema: SCHEMA,
    });
  const tables = async (schema: string) =>
    (
      await pool.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_name NOT LIKE '\\_\\_%' ORDER BY 1",
        [schema],
      )
    ).rows.map((row) => row.table_name);
  const configs = async () =>
    (
      await pool.query<{ row: string }>(
        "SELECT plugin_id || '/' || config_id AS row FROM plugin_configs ORDER BY 1",
      )
    ).rows.map(({ row }) => row);
  const BUILTIN = [{ when: 1000, sql: 'CREATE TABLE "streams" ("id" text PRIMARY KEY);' }];

  beforeAll(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "displaced-"));
    admin = new Pool({ connectionString: PG_URL, max: 1 });
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    const url = new URL(PG_URL);
    url.pathname = `/${databaseName}`;
    pool = new Pool({ connectionString: url.toString(), max: 2 });
    await migrate(drizzle(pool), {
      migrationsFolder: path.join(import.meta.dir, "..", "..", "drizzle"),
    });
  }, 60_000);
  afterAll(async () => {
    await pool?.end();
    if (admin) await dropTestDatabase({ pool: admin, name: databaseName });
    await admin?.end();
    fs.rmSync(folder, { recursive: true, force: true });
  }, 60_000);
  beforeEach(async () => {
    await pool.query(`
      DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE;
      DROP SCHEMA IF EXISTS "plugin_nats__acme_nats" CASCADE;
      DROP SCHEMA IF EXISTS "plugin_acme-nats" CASCADE;
      DELETE FROM plugins;
      DELETE FROM plugin_configs;
      INSERT INTO plugin_configs (plugin_id, config_id, data) VALUES ('nats', 'settings', '{"from":"acme"}');
      INSERT INTO plugins (name, version, path, is_uninstallable, metadata_plugin_id)
        VALUES ('@acme/nats', '1.0.0', '/nowhere', true, 'nats');`);
    displaced = [];
  });

  it("moves an installed plugin's data aside for a new built-in one", async () => {
    await migrateInstalled();
    await pool.query(`INSERT INTO "${SCHEMA}"."subjects" VALUES ('kept')`);
    await migrateBuiltin(BUILTIN);

    expect(displaced).toEqual([{ packageName: "@acme/nats", schema: "plugin_nats__acme_nats" }]);
    // Without the move, the built-in migration (older) would have been skipped.
    expect(await tables(SCHEMA)).toEqual(["streams"]);
    const { rows } = await pool.query(`SELECT * FROM "plugin_nats__acme_nats"."subjects"`);
    expect(rows).toEqual([{ id: "kept" }]);
    // The built-in plugin must not read the other one's config as its own.
    expect(await configs()).toEqual(["plugin_nats__acme_nats/settings"]);

    // The next start finds it settled.
    await migrateBuiltin(BUILTIN);
    expect(displaced).toEqual([]);
  });

  it("gives the data back to a version with an id of its own", async () => {
    await migrateInstalled();
    await pool.query(`INSERT INTO "${SCHEMA}"."subjects" VALUES ('kept')`);
    await migrateBuiltin(BUILTIN);
    for (const attempt of [1, 2]) {
      await runPluginMigrations({
        pool,
        migrationsFolder: migrations([
          { when: FOREIGN[0]!, sql: 'CREATE TABLE "subjects" ("id" text PRIMARY KEY);' },
        ]),
        migrationsSchema: "plugin_acme-nats",
        settleOwnership: (args) =>
          reclaimDisplacedData({ ...args, packageName: "@acme/nats", pluginId: "acme-nats" }),
      });
      const { rows } = await pool.query(`SELECT * FROM "plugin_acme-nats"."subjects"`);
      expect(rows, `attempt ${attempt}`).toEqual([{ id: "kept" }]);
    }
    expect(await tables(SCHEMA)).toEqual(["streams"]);
    expect(await configs()).toEqual(["acme-nats/settings"]);
  });

  it("lets a built-in plugin migrate that shared its schema all along", async () => {
    await migrateBuiltin(BUILTIN);
    await migrateInstalled();
    // Drizzle would skip 2000: the newest entry here is the installed plugin's.
    await migrateBuiltin([
      ...BUILTIN,
      { when: 2000, sql: 'CREATE TABLE "consumers" ("id" text PRIMARY KEY);' },
    ]);
    expect(displaced).toEqual([{ packageName: "@acme/nats", schema: undefined }]);
    expect(await tables(SCHEMA)).toEqual(["consumers", "streams", "subjects"]);
    expect(await configs()).toEqual(["nats/settings"]);
  });

  it("does nothing without a clash", async () => {
    await pool.query("UPDATE plugins SET metadata_plugin_id = 'other'");
    await migrateBuiltin(BUILTIN);
    await migrateBuiltin(BUILTIN);
    expect(displaced).toEqual([]);
    expect(await tables(SCHEMA)).toEqual(["streams"]);
  });
});
