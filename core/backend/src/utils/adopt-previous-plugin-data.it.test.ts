/**
 * A plugin renamed through `previousPluginIds` keeps its tables, rows, settings
 * and migration history, against a real Postgres. Gated behind `CHECKSTACK_IT=1`.
 *
 * The databases are DUMPS of what earlier releases really wrote
 * (`__fixtures__/renamed-plugin/<release>.sql`): the tips plugin's migrations run
 * by that release's own code under the old id `tips-old` with one stored row,
 * and then under the new id `tips`, which is the empty second schema those
 * releases created instead of renaming the first one. Each test starts from its
 * own database.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { testPluginMetadata } from "@checkstack/common";
import { dropTestDatabase, isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import {
  adoptPreviousPluginData,
  listPluginDataConflicts,
  resolvePluginDataConflict,
} from "./adopt-previous-plugin-data";
import { runPluginMigrations } from "./run-plugin-migrations";
import { prepareRuntimeMigrationsFolder } from "./strip-public-schema";

// Real migrations on a busy machine take longer than the default 5 s.
setDefaultTimeout(60_000);

const ADMIN_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://checkstack:checkstack@localhost:5432/checkstack";
const TIPS_MIGRATIONS = resolve(import.meta.dir, "../../../tips-backend/drizzle");
const CORE_MIGRATIONS = resolve(import.meta.dir, "../../drizzle");
const RELEASES = ["v0.149.0", "v1.0.0-rc.18"] as const;
const metadata = testPluginMetadata({
  pluginId: "tips",
  previousPluginIds: ["tips-old"],
});

describe.skipIf(!isIntegrationEnabled())("a renamed plugin (Postgres)", () => {
  let admin: Pool;
  const open: Array<{ name: string; pool: Pool }> = [];
  const lines: string[] = [];
  const log = (message: string) => void lines.push(message);
  const logger = { info: log, warn: log, error: log };

  beforeAll(() => {
    admin = new Pool({ connectionString: ADMIN_URL });
  });
  afterEach(async () => {
    lines.length = 0;
    for (const { name, pool } of open.splice(0)) {
      await pool.end();
      await dropTestDatabase({ pool: admin, name });
    }
  });
  afterAll(async () => admin?.end());

  /** A database as `release` left it, with this release's core tables. */
  async function database(release?: (typeof RELEASES)[number]): Promise<Pool> {
    const name = `it_rename_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
    await admin.query(`CREATE DATABASE "${name}"`);
    const url = new URL(ADMIN_URL);
    url.pathname = `/${name}`;
    const pool = new Pool({ connectionString: url.toString() });
    open.push({ name, pool });
    await migrate(drizzle(pool), { migrationsFolder: CORE_MIGRATIONS });
    if (release) {
      await pool.query(
        readFileSync(
          resolve(import.meta.dir, `__fixtures__/renamed-plugin/${release}.sql`),
          "utf8",
        ),
      );
    }
    return pool;
  }

  /** What the loader does for the plugin, in its order. */
  async function start({
    pool,
    installed = new Set(["tips"]),
  }: {
    pool: Pool;
    installed?: ReadonlySet<string>;
  }): Promise<void> {
    const runtime = prepareRuntimeMigrationsFolder({ migrationsFolder: TIPS_MIGRATIONS });
    try {
      await runPluginMigrations({
        pool,
        migrationsFolder: runtime.folder,
        migrationsSchema: "plugin_tips",
        settleOwnership: ({ client }) =>
          adoptPreviousPluginData({ client, metadata, installedPluginIds: installed, logger }),
      });
    } finally {
      runtime.cleanup();
    }
  }

  const tips = async (pool: Pool, schema = "plugin_tips") =>
    (
      await pool.query<{ tip_id: string }>(
        `SELECT tip_id FROM "${schema}".user_tip_dismissal ORDER BY tip_id`,
      )
    ).rows.map((row) => row.tip_id);
  const schemas = async (pool: Pool) =>
    (
      await pool.query<{ name: string }>(
        "SELECT nspname AS name FROM pg_namespace WHERE nspname LIKE 'plugin_tips%' OR nspname LIKE 'replaced_%' ORDER BY 1",
      )
    ).rows.map((row) => row.name);
  const migrationCount = async (pool: Pool, schema = "plugin_tips") =>
    (
      await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM "${schema}".__drizzle_migrations`,
      )
    ).rows[0].n;
  const dropNewSchema = (pool: Pool) => pool.query("DROP SCHEMA plugin_tips CASCADE");
  const store = (pool: Pool, pluginId: string, configId: string, value: string) =>
    pool.query(
      "INSERT INTO plugin_configs (plugin_id, config_id, data) VALUES ($1, $2, $3)",
      [pluginId, configId, JSON.stringify({ version: 1, pluginId, data: { value } })],
    );
  const settings = async (pool: Pool) =>
    (
      await pool.query<{ plugin_id: string; config_id: string; data: { pluginId: string; data: { value: string } } }>(
        "SELECT plugin_id, config_id, data FROM plugin_configs ORDER BY config_id, plugin_id",
      )
    ).rows;

  it("starts empty on a fresh install", async () => {
    const pool = await database();
    await start({ pool });
    expect(await tips(pool)).toEqual([]);
    expect(await schemas(pool)).toEqual(["plugin_tips"]);
    expect(await listPluginDataConflicts({ pool })).toEqual([]);
  });

  for (const release of RELEASES) {
    describe(`coming from ${release}`, () => {
      it("keeps rows and migration history, and applies only what is new", async () => {
        const pool = await database(release);
        await dropNewSchema(pool);
        await store(pool, "tips-old", "prefs", "mine");
        const before = await migrationCount(pool, "plugin_tips-old");

        await start({ pool });
        expect(await tips(pool)).toEqual(["old-tip"]);
        expect(await schemas(pool)).toEqual(["plugin_tips"]);
        const fresh = await database();
        await start({ pool: fresh });
        expect(await migrationCount(pool)).toBe(await migrationCount(fresh));
        expect(before).toBeLessThanOrEqual(await migrationCount(pool));
        expect(await settings(pool)).toEqual([
          {
            plugin_id: "tips",
            config_id: "prefs",
            data: { version: 1, pluginId: "tips", data: { value: "mine" } } as never,
          },
        ]);

        // The next start finds nothing to do.
        lines.length = 0;
        await start({ pool });
        expect(await tips(pool)).toEqual(["old-tip"]);
        expect(lines).toEqual([]);
      });

      it("repairs the empty schema that release created, without dropping it", async () => {
        const pool = await database(release);
        expect(await schemas(pool)).toEqual(["plugin_tips", "plugin_tips-old"]);
        await start({ pool });
        expect(await tips(pool)).toEqual(["old-tip"]);
        expect(await listPluginDataConflicts({ pool })).toEqual([]);
        const names = await schemas(pool);
        expect(names).toHaveLength(2);
        expect(names[1]).toMatch(/^replaced_\d+_plugin_tips$/);
      });

      it("keeps both and asks when both hold data; each choice works", async () => {
        for (const choice of ["current", "previous"] as const) {
          const pool = await database(release);
          await pool.query(
            "INSERT INTO plugin_tips.user_tip_dismissal (user_id, tip_id) VALUES ('user-1', 'new-tip')",
          );
          await store(pool, "tips-old", "prefs", "old");
          await store(pool, "tips", "prefs", "new");

          await start({ pool });
          // Untouched, and the plugin runs.
          expect(await tips(pool)).toEqual(["new-tip"]);
          expect(await tips(pool, "plugin_tips-old")).toEqual(["old-tip"]);
          expect((await settings(pool)).map((row) => row.data.data.value)).toEqual(["new", "old"]);
          const [conflict] = await listPluginDataConflicts({ pool });
          expect(conflict).toMatchObject({ pluginId: "tips", previousPluginId: "tips-old" });

          const decide = () =>
            resolvePluginDataConflict({
              pool,
              pluginId: "tips",
              previousPluginId: "tips-old",
              choice,
              migrationsFolder: TIPS_MIGRATIONS,
              logger,
            });
          // Two administrators click at once.
          expect((await Promise.all([decide(), decide()])).toSorted()).toEqual([false, true]);

          expect(await tips(pool)).toEqual([choice === "previous" ? "old-tip" : "new-tip"]);
          const own = (await settings(pool)).filter((row) => row.plugin_id === "tips");
          expect(own.map((row) => row.data.data.value)).toEqual([
            choice === "previous" ? "old" : "new",
          ]);
          // Nothing is gone, whatever was chosen.
          const everywhere = await Promise.all(
            (await schemas(pool)).map((name) => tips(pool, name)),
          );
          expect(everywhere.flat().toSorted()).toEqual(["new-tip", "old-tip"]);
          expect(await settings(pool)).toHaveLength(2);

          // Decided: the next start neither asks again nor changes anything.
          await start({ pool });
          expect(await listPluginDataConflicts({ pool })).toEqual([]);
          expect(await tips(pool)).toEqual([choice === "previous" ? "old-tip" : "new-tip"]);
        }
      });
    });
  }

  it("hides a conflict once another package was installed with the old id", async () => {
    const pool = await database("v1.0.0-rc.18");
    await pool.query(
      "INSERT INTO plugin_tips.user_tip_dismissal (user_id, tip_id) VALUES ('user-1', 'new-tip')",
    );
    await start({ pool });
    expect(await listPluginDataConflicts({ pool })).toHaveLength(1);
    await pool.query(
      "INSERT INTO plugins (name, path, type, metadata_plugin_id) VALUES ('@acme/x', '/x', 'backend', 'tips-old')",
    );
    expect(await listPluginDataConflicts({ pool })).toEqual([]);
    const resolved = await resolvePluginDataConflict({
      pool,
      pluginId: "tips",
      previousPluginId: "tips-old",
      choice: "previous",
      migrationsFolder: TIPS_MIGRATIONS,
      logger,
    });
    expect(resolved).toBe(false);
    expect(await tips(pool, "plugin_tips-old")).toEqual(["old-tip"]);
  });

  it("is safe when several pods start at once", async () => {
    const pool = await database("v0.149.0");
    await Promise.all([start({ pool }), start({ pool }), start({ pool })]);
    expect(await tips(pool)).toEqual(["old-tip"]);
    expect(await schemas(pool)).toHaveLength(2);
  });

  it("never takes the data of a plugin that is installed", async () => {
    const pool = await database("v1.0.0-rc.18");
    await start({ pool, installed: new Set(["tips", "tips-old"]) });
    expect(await tips(pool, "plugin_tips-old")).toEqual(["old-tip"]);
    expect(await tips(pool)).toEqual([]);
    expect(lines.join("\n")).toContain("a plugin with that id is installed");
  });
});
