/**
 * Integration test (real Postgres): every kind of query a plugin can write on
 * its scoped database runs in the plugin's own schema.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import { isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { count, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import { createScopedDb } from "./scoped-db";

const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ?? "postgres://checkstack:checkstack@localhost:5432/checkstack";
const SCHEMA = `it_scoped_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
/** Exists only in the test's own schema: without the search_path it is not found. */
const items = pgTable("scoped_items", { id: integer("id").primaryKey(), name: text("name") });

describe.skipIf(!isIntegrationEnabled())("the scoped database on Postgres", () => {
  const pool = new Pool({ connectionString: PG_URL, max: 2 });
  const db = createScopedDb<{ items: typeof items }>(
    drizzle(pool) as unknown as SafeDatabase<Record<string, unknown>>,
    SCHEMA,
  );

  beforeAll(async () => {
    await pool.query(`CREATE SCHEMA ${SCHEMA}`);
    await pool.query(`CREATE TABLE ${SCHEMA}.scoped_items (id integer PRIMARY KEY, name text)`);
  });
  afterAll(async () => {
    await pool.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
    await pool.end();
  });

  it("runs insert, select, update, delete, count and raw SQL in the schema", async () => {
    await db.insert(items).values([{ id: 1, name: "a" }, { id: 2, name: "b" }, { id: 3, name: "c" }]);
    await db.update(items).set({ name: "z" }).where(eq(items.id, 3));
    await db.delete(items).where(eq(items.id, 2));
    expect(await db.select().from(items).orderBy(items.id)).toEqual([
      { id: 1, name: "a" },
      { id: 3, name: "z" },
    ]);
    expect(await db.$count(items)).toBe(2);
    expect((await db.execute(sql`select 1 from scoped_items`)).rows).toHaveLength(2);
  });

  it("runs a query that starts with WITH in the schema", async () => {
    const ranked = db.$with("ranked").as(
      db
        .select({ name: items.name, rank: sql<number>`row_number() over (order by ${items.id} desc)`.as("rank") })
        .from(items),
    );
    const rows = await db.with(ranked).select({ name: ranked.name }).from(ranked).where(sql`${ranked.rank} <= 1`);
    expect(rows).toEqual([{ name: "z" }]);
  });

  it("runs an update that starts with WITH in the schema", async () => {
    const total = db.$with("total").as(db.select({ n: count().as("n") }).from(items));
    await db.with(total).update(items).set({ name: sql`(select n from ${total})::text` }).where(eq(items.id, 1));
    expect(await db.select({ name: items.name }).from(items).where(eq(items.id, 1))).toEqual([{ name: "2" }]);
  });
});
