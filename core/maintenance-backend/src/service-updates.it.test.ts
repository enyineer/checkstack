/**
 * Integration test for MaintenanceService.editUpdate / deleteUpdate status
 * re-derivation against a REAL Postgres. The mocked-DB unit tests cannot prove
 * the transactional recompute of `maintenances.status` from the timeline, which
 * is exactly the header/timeline-divergence class this feature prevents.
 *
 * "Current status" = the `statusChange` of the MOST RECENT status-bearing
 * update (message-only updates ignored). Mirrors the incident twin.
 *
 * Gated on CHECKSTACK_IT so it runs in CI (shared compose Postgres) and is
 * skipped in the default `bun test` run, matching the other *.it.test.ts here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { Pool } from "pg";
import * as schema from "./schema";
import { MaintenanceService } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

let testDb: TestDb<typeof schema>;
let pool: Pool;
let service: MaintenanceService;

async function insertMaintenance(id: string, status: string): Promise<void> {
  await pool.query(
    `INSERT INTO maintenances (id, title, status, start_at, end_at)
     VALUES ($1, 'it', $2, now(), now() + interval '1 hour')`,
    [id, status],
  );
}

async function insertUpdate(row: {
  id: string;
  maintenanceId: string;
  statusChange: string | null;
  createdAt: string;
}): Promise<void> {
  await pool.query(
    `INSERT INTO maintenance_updates
       (id, maintenance_id, message, status_change, created_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [row.id, row.maintenanceId, "msg", row.statusChange, row.createdAt],
  );
}

async function headerStatus(id: string): Promise<string> {
  const res = await pool.query(
    `SELECT status FROM maintenances WHERE id = $1`,
    [id],
  );
  return res.rows[0]?.status as string;
}

async function updateRow(id: string): Promise<{
  message: string;
  editedAt: Date | null;
  editHistory: Array<{ message: string; createdAt: string; editedAt: string }>;
}> {
  const res = await pool.query(
    `SELECT message, edited_at, edit_history
       FROM maintenance_updates WHERE id = $1`,
    [id],
  );
  const row = res.rows[0];
  return {
    message: row.message as string,
    editedAt: row.edited_at as Date | null,
    editHistory: row.edit_history as Array<{
      message: string;
      createdAt: string;
      editedAt: string;
    }>,
  };
}

describe.skipIf(!isIntegrationEnabled())(
  "MaintenanceService edit/delete status re-derivation (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
      const db = testDb.db;
      service = new MaintenanceService(db);
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await pool.query(`TRUNCATE maintenances, maintenance_updates CASCADE`);
    });

    it("deleting the LATEST status-bearing update re-derives the header", async () => {
      await insertMaintenance("m", "in_progress");
      await insertUpdate({
        id: "u1",
        maintenanceId: "m",
        statusChange: "scheduled",
        createdAt: "2026-01-01T00:00:00Z",
      });
      await insertUpdate({
        id: "u2",
        maintenanceId: "m",
        statusChange: "in_progress",
        createdAt: "2026-01-01T01:00:00Z",
      });

      expect(await service.deleteUpdate("u2", "m")).toBe("m");
      expect(await headerStatus("m")).toBe("scheduled");
    });

    it("deleting a NON-latest status-bearing update leaves the header", async () => {
      await insertMaintenance("m", "in_progress");
      await insertUpdate({
        id: "u1",
        maintenanceId: "m",
        statusChange: "scheduled",
        createdAt: "2026-01-01T00:00:00Z",
      });
      await insertUpdate({
        id: "u2",
        maintenanceId: "m",
        statusChange: "in_progress",
        createdAt: "2026-01-01T01:00:00Z",
      });

      expect(await service.deleteUpdate("u1", "m")).toBe("m");
      expect(await headerStatus("m")).toBe("in_progress");
    });

    it("deleting a MESSAGE-ONLY update never changes the header", async () => {
      await insertMaintenance("m", "in_progress");
      await insertUpdate({
        id: "u1",
        maintenanceId: "m",
        statusChange: "in_progress",
        createdAt: "2026-01-01T00:00:00Z",
      });
      await insertUpdate({
        id: "u2",
        maintenanceId: "m",
        statusChange: null,
        createdAt: "2026-01-01T01:00:00Z",
      });

      expect(await service.deleteUpdate("u2", "m")).toBe("m");
      expect(await headerStatus("m")).toBe("in_progress");
    });

    it("editing the latest status-bearing update updates the header (message-only latest edge case)", async () => {
      await insertMaintenance("m", "in_progress");
      await insertUpdate({
        id: "u1",
        maintenanceId: "m",
        statusChange: "scheduled",
        createdAt: "2026-01-01T00:00:00Z",
      });
      await insertUpdate({
        id: "u2",
        maintenanceId: "m",
        statusChange: "in_progress",
        createdAt: "2026-01-01T01:00:00Z",
      });
      await insertUpdate({
        id: "u3",
        maintenanceId: "m",
        statusChange: null,
        createdAt: "2026-01-01T02:00:00Z",
      });

      await service.editUpdate({
        id: "u2",
        maintenanceId: "m",
        statusChange: "completed",
      });
      expect(await headerStatus("m")).toBe("completed");
    });

    it("deleting the latest status-bearing update behind a message-only latest row re-derives correctly", async () => {
      await insertMaintenance("m", "in_progress");
      await insertUpdate({
        id: "u1",
        maintenanceId: "m",
        statusChange: "scheduled",
        createdAt: "2026-01-01T00:00:00Z",
      });
      await insertUpdate({
        id: "u2",
        maintenanceId: "m",
        statusChange: "in_progress",
        createdAt: "2026-01-01T01:00:00Z",
      });
      await insertUpdate({
        id: "u3",
        maintenanceId: "m",
        statusChange: null,
        createdAt: "2026-01-01T02:00:00Z",
      });

      expect(await service.deleteUpdate("u2", "m")).toBe("m");
      expect(await headerStatus("m")).toBe("scheduled");
    });

    it("archives the prior version into edit_history and stamps edited_at on a real change", async () => {
      await insertMaintenance("m", "scheduled");
      await insertUpdate({
        id: "u1",
        maintenanceId: "m",
        statusChange: "scheduled",
        createdAt: "2026-01-01T00:00:00Z",
      });

      const before = await updateRow("u1");
      expect(before.editedAt).toBeNull();
      expect(before.editHistory).toEqual([]);

      await service.editUpdate({
        id: "u1",
        maintenanceId: "m",
        message: "corrected wording",
      });

      const after = await updateRow("u1");
      expect(after.message).toBe("corrected wording");
      expect(after.editedAt).not.toBeNull();
      expect(after.editHistory).toHaveLength(1);
      expect(after.editHistory[0].message).toBe("msg");
    });

    it("a no-op edit (unchanged fields) neither archives nor stamps edited_at", async () => {
      await insertMaintenance("m", "scheduled");
      await insertUpdate({
        id: "u1",
        maintenanceId: "m",
        statusChange: "scheduled",
        createdAt: "2026-01-01T00:00:00Z",
      });

      await service.editUpdate({
        id: "u1",
        maintenanceId: "m",
        message: "msg",
        statusChange: "scheduled",
      });

      const after = await updateRow("u1");
      expect(after.editedAt).toBeNull();
      expect(after.editHistory).toEqual([]);
    });

    it("re-timing an update (createdAt) re-derives the header even without a status edit", async () => {
      await insertMaintenance("m", "in_progress");
      await insertUpdate({
        id: "u1",
        maintenanceId: "m",
        statusChange: "scheduled",
        createdAt: "2026-01-01T00:00:00Z",
      });
      await insertUpdate({
        id: "u2",
        maintenanceId: "m",
        statusChange: "in_progress",
        createdAt: "2026-01-01T01:00:00Z",
      });
      expect(await headerStatus("m")).toBe("in_progress");

      // Move u1 AFTER u2 without touching its status; u1 is now the latest
      // status-bearing update, so the header must fall back to its status.
      await service.editUpdate({
        id: "u1",
        maintenanceId: "m",
        createdAt: new Date("2026-01-01T02:00:00Z"),
      });
      expect(await headerStatus("m")).toBe("scheduled");
    });

    it("restamps a system-written update to the window moment without marking it edited", async () => {
      await insertMaintenance("m", "in_progress");
      await insertUpdate({
        id: "auto",
        maintenanceId: "m",
        statusChange: "in_progress",
        createdAt: "2026-01-02T00:00:00Z",
      });
      await service.restampAutomaticUpdate({
        updateId: "auto",
        maintenanceId: "m",
        at: new Date("2026-01-01T01:00:00Z"),
      });
      const res = await pool.query(
        `SELECT created_at, edited_at FROM maintenance_updates WHERE id = 'auto'`,
      );
      expect((res.rows[0].created_at as Date).toISOString()).toBe("2026-01-01T01:00:00.000Z");
      expect(res.rows[0].edited_at).toBeNull();

      // Never moves an entry into the future.
      await service.restampAutomaticUpdate({
        updateId: "auto",
        maintenanceId: "m",
        at: new Date("2026-06-01T00:00:00Z"),
      });
      const again = await pool.query(`SELECT created_at FROM maintenance_updates WHERE id = 'auto'`);
      expect((again.rows[0].created_at as Date).toISOString()).toBe("2026-01-01T01:00:00.000Z");
    });
  },
);
