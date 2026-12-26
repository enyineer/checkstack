/**
 * Integration test (real Postgres) for core migration `0006` (`hook_outbox`) on
 * a POPULATED database: the chain is applied up to 0005, the platform tables
 * are filled with rows, then 0006 runs as it would on an upgraded install. The
 * existing rows must survive untouched and the new table must be usable.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { isIntegrationEnabled } from "@checkstack/test-utils-backend";

const folder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "drizzle");
const files = readdirSync(folder).filter((f) => f.endsWith(".sql")).toSorted();
const statementsOf = (file: string): string[] =>
  readFileSync(resolve(folder, file), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);

describe.skipIf(!isIntegrationEnabled())("migration 0006: hook_outbox on a populated database", () => {
  const schemaName = `it_mig_${crypto.randomUUID().replaceAll("-", "")}`;
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({
      connectionString:
        process.env.CHECKSTACK_IT_PG_URL ??
        "postgres://checkstack:checkstack@localhost:5432/checkstack",
      max: 1,
    });
    await pool.query(`CREATE SCHEMA "${schemaName}"`);
    await pool.query(`SET search_path TO "${schemaName}"`);
  });
  afterAll(async () => {
    await pool.query(`DROP SCHEMA "${schemaName}" CASCADE`);
    await pool.end();
  });

  it("applies cleanly over existing rows and keeps them", async () => {
    const hookMigration = files.find((f) => f.startsWith("0006_"))!;
    for (const file of files.filter((f) => f < "0006")) {
      for (const statement of statementsOf(file)) await pool.query(statement);
    }
    // A populated, previous-migration database.
    await pool.query(
      `INSERT INTO "plugins" ("name","path","type") VALUES ('@acme/a-backend','/p/a','backend'),('@acme/b-backend','/p/b','backend')`,
    );
    await pool.query(
      `INSERT INTO "plugin_configs" ("plugin_id","config_id","data") VALUES ('a','settings','{"x":1}')`,
    );
    const before = (await pool.query(`SELECT count(*)::int AS n FROM "plugins"`)).rows[0].n;
    expect(before).toBe(2);

    for (const statement of statementsOf(hookMigration)) await pool.query(statement);

    expect((await pool.query(`SELECT count(*)::int AS n FROM "plugins"`)).rows[0].n).toBe(2);
    await pool.query(
      `INSERT INTO "hook_outbox" ("hook_id","queue_id","payload","meta") VALUES ('a.b.created','a.b.created','{"ids":["1"]}'::jsonb,'{"actor":{"type":"system"}}'::jsonb)`,
    );
    const row = (await pool.query(`SELECT id, attempts, dispatched_at FROM "hook_outbox"`)).rows[0];
    expect(row.attempts).toBe(0);
    expect(row.dispatched_at).toBeNull();
    const index = await pool.query(
      `SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = 'hook_outbox_pending_idx'`,
      [schemaName],
    );
    expect(index.rows[0].indexdef).toContain("dispatched_at IS NULL");
  });

  it("0008 dates the events nobody handed over yet, also on a database in another time zone", async () => {
    await pool.query(`TRUNCATE "hook_outbox"`);
    await pool.query(`SET TIME ZONE 'America/New_York'`);
    for (const file of files.filter((f) => f > "0007" && f < "0008")) {
      for (const statement of statementsOf(file)) await pool.query(statement);
    }
    const insert = async (id: string, extra = "") =>
      await pool.query(
        `INSERT INTO "hook_outbox" ("hook_id","queue_id","payload","meta"${extra ? ',"dispatched_at"' : ""}) VALUES ($1,'q','{}'::jsonb,'{"actor":{"type":"system"}}'::jsonb${extra})`,
        [id],
      );
    await insert("waiting");
    await insert("done", ", now()");
    for (const statement of statementsOf(files.find((f) => f.startsWith("0008_"))!)) {
      await pool.query(statement);
    }
    const { rows } = await pool.query(`SELECT hook_id, meta FROM "hook_outbox" ORDER BY hook_id`);
    expect(rows[0].meta).toEqual({ actor: { type: "system" } });
    const { actor, occurredAt } = rows[1].meta;
    expect(actor).toEqual({ type: "system" });
    // Not five hours off.
    expect(Math.abs(Date.now() - new Date(occurredAt).getTime())).toBeLessThan(60_000);
  });
});
