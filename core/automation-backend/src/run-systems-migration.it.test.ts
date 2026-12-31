/**
 * Migration 0024 against a REAL Postgres on populated data: runs from before
 * `system_ids` get the systems of their stored subject and of their trigger
 * data, odd shapes are left alone, and a second backfill changes nothing.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const backfill = readFileSync(join(migrationsFolder, "0024_rainy_thaddeus_ross.sql"), "utf8")
  .split("--> statement-breakpoint")
  .find((statement) => statement.includes('UPDATE "automation_runs"'));

let testDb: TestDb<typeof schema>;
let pool: Pool;

describe.skipIf(!isIntegrationEnabled())("migration 0024: the systems of older runs", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    pool = testDb.pool;
  });
  afterAll(async () => {
    await testDb?.dispose();
  });

  it("fills system_ids from the subject and the trigger data", async () => {
    if (!backfill) throw new Error("migration 0024 has no backfill");
    await pool.query(`INSERT INTO automations (id, name, definition) VALUES ('a', 'a', '{}')`);
    const rows: Array<{ id: string; subject: unknown; payload: unknown; expected: string[] }> = [
      { id: "incident", subject: null, payload: { systemIds: ["s2", "s1"] }, expected: ["s1", "s2"] },
      { id: "single", subject: null, payload: { systemId: "s1" }, expected: ["s1"] },
      { id: "both", subject: { systems: ["s3"] }, payload: { systemId: "s1" }, expected: ["s1", "s3"] },
      { id: "none", subject: { systems: [] }, payload: { issueKey: "OPS-1" }, expected: [] },
      { id: "odd", subject: null, payload: { systemId: 7, systemIds: null }, expected: [] },
      { id: "platform", subject: null, payload: { systemId: null }, expected: [] },
    ];
    for (const row of rows) {
      await pool.query(
        `INSERT INTO automation_runs (id, automation_id, trigger_id, trigger_event_id, trigger_payload, subject, status)
         VALUES ($1, 'a', 't', 'e', $2::jsonb, $3::jsonb, 'success')`,
        [row.id, JSON.stringify(row.payload), row.subject === null ? null : JSON.stringify(row.subject)],
      );
    }
    await pool.query(backfill);
    await pool.query(backfill); // idempotent
    const { rows: stored } = await pool.query(`SELECT id, system_ids FROM automation_runs`);
    expect(Object.fromEntries(stored.map((row) => [row.id, row.system_ids.toSorted()]))).toEqual(
      Object.fromEntries(rows.map((row) => [row.id, row.expected])),
    );
  });
});
