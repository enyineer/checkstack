/**
 * A plugin an administrator installs may name its tables like tables of the
 * platform, against a real Postgres. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dropTestDatabase, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { Pool } from "pg";
import { resolvePluginDataConflict } from "./adopt-previous-plugin-data";
import { runPluginMigrations } from "./run-plugin-migrations";

setDefaultTimeout(60_000);

const ADMIN_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";

describe.skipIf(!isIntegrationEnabled())("table names of an installed plugin (Postgres)", () => {
  const name = `it_names_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "plugin-names-"));
  let admin: Pool;
  let pool: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: ADMIN_URL });
    await admin.query(`CREATE DATABASE "${name}"`);
    const url = new URL(ADMIN_URL);
    url.pathname = `/${name}`;
    pool = new Pool({ connectionString: url.toString() });
    // One table named like the platform's, one like somebody else's.
    await pool.query(
      `CREATE TABLE "plugins" ("name" text); INSERT INTO "plugins" VALUES ('core row');
       CREATE TABLE "feeds" ("name" text); INSERT INTO "feeds" VALUES ('foreign row');`,
    );
    fs.mkdirSync(path.join(folder, "meta"));
    fs.writeFileSync(
      path.join(folder, "0000_init.sql"),
      'CREATE TABLE "plugins" ("id" text);\n--> statement-breakpoint\nCREATE TABLE "feeds" ("id" text);',
    );
    fs.writeFileSync(
      path.join(folder, "meta/_journal.json"),
      JSON.stringify({
        version: "7",
        dialect: "postgresql",
        entries: [{ idx: 0, version: "7", when: 1, tag: "0000_init", breakpoints: true }],
      }),
    );
    fs.writeFileSync(
      path.join(folder, "meta/0000_snapshot.json"),
      JSON.stringify({
        tables: {
          "public.plugins": { name: "plugins", schema: "" },
          "public.feeds": { name: "feeds", schema: "" },
        },
      }),
    );
  });
  afterAll(async () => {
    fs.rmSync(folder, { recursive: true, force: true });
    await pool?.end();
    if (admin) {
      await dropTestDatabase({ pool: admin, name });
      await admin.end();
    }
  });

  it("creates them in its own schema and leaves the others where they are", async () => {
    await runPluginMigrations({
      pool,
      migrationsFolder: folder,
      migrationsSchema: "plugin_acme",
      runtimeInstalled: true,
    });

    const { rows } = await pool.query<{ table: string }>(
      `SELECT schemaname || '.' || tablename AS "table" FROM pg_tables
        WHERE tablename IN ('plugins', 'feeds') ORDER BY 1`,
    );
    expect(rows.map(({ table }) => table)).toEqual([
      "plugin_acme.feeds",
      "plugin_acme.plugins",
      "public.feeds",
      "public.plugins",
    ]);
    const core = await pool.query('SELECT "name" FROM public."plugins"');
    expect(core.rows).toEqual([{ name: "core row" }]);
  });

  it("leaves them there when an administrator chooses the data of the plugin's old id", async () => {
    await pool.query(
      `ALTER TABLE public."plugins" ADD COLUMN IF NOT EXISTS "metadata_plugin_id" text;
       CREATE TABLE plugin_data_conflicts (plugin_id text, previous_plugin_id text,
         detected_at timestamptz DEFAULT now(), choice text, resolved_at timestamptz);
       INSERT INTO plugin_data_conflicts VALUES ('acme-new', 'acme-old');
       CREATE TABLE plugin_configs (plugin_id text, config_id text, data jsonb);
       CREATE SCHEMA "plugin_acme-old";
       CREATE TABLE "plugin_acme-old"."settings" ("id" text);
       INSERT INTO "plugin_acme-old"."settings" VALUES ('old row');`,
    );
    const resolved = await resolvePluginDataConflict({
      pool,
      pluginId: "acme-new",
      previousPluginId: "acme-old",
      choice: "previous",
      migrationsFolder: folder,
      logger: { info: () => {} },
    });
    expect(resolved).toBe(true);
    const foreign = await pool.query('SELECT "name" FROM public."feeds"');
    expect(foreign.rows).toEqual([{ name: "foreign row" }]);
    const own = await pool.query('SELECT "id" FROM "plugin_acme-new"."settings"');
    expect(own.rows).toEqual([{ id: "old row" }]);
  });
});
