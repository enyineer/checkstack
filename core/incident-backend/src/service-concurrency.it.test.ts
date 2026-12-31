/**
 * Two writers on one incident, against a REAL Postgres: a mocked db cannot show
 * what concurrent transactions do to the timeline.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { AdvisoryLockService } from "@checkstack/backend-api";
import * as schema from "./schema";
import { IncidentService } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const noopAdvisoryLock: AdvisoryLockService = {
  tryAcquire: async () => null,
  withXactLock: async ({ fn }) => fn(),
};

describe.skipIf(!isIntegrationEnabled())(
  "incident timeline writes (shared Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let service: IncidentService;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      service = new IncidentService(testDb.db, noopAdvisoryLock);
    });
    afterAll(async () => {
      await testDb?.dispose();
    });
    beforeEach(async () => {
      await testDb.pool.query(`TRUNCATE incidents CASCADE`);
    });

    const open = () =>
      service.createIncident({
        title: "Outage",
        severity: "major",
        suppressNotifications: false,
        systemIds: ["sys"],
      });
    const read = async (id: string) => {
      const found = await service.getIncident(id);
      if (!found) throw new Error("the incident is gone");
      return found;
    };

    it("two concurrent resolves write one resolution entry", async () => {
      const { id } = await open();
      const outcomes = await Promise.all([
        service.resolveIncident(id),
        service.resolveIncident(id),
      ]);
      expect(outcomes.map((o) => o?.resolved).toSorted()).toEqual([false, true]);
      const { updates } = await read(id);
      expect(updates.filter((u) => u.statusChange === "resolved")).toHaveLength(1);
    });

    it("two concurrent edits both stay in the history", async () => {
      const { id } = await open();
      const update = await service.addUpdate({ incidentId: id, message: "v1" });
      await Promise.all(
        ["v2", "v3"].map((message) =>
          service.editUpdate({ id: update.id, incidentId: id, message }),
        ),
      );
      const [edited] = (await read(id)).updates;
      expect(edited?.editHistory).toHaveLength(2);
      expect(edited?.editHistory?.map((h) => h.message)).toContain("v1");
    });

    it("keeps the resolve time through later edits and drops it on reopening", async () => {
      const { id } = await open();
      expect((await read(id)).resolvedAt).toBeNull();
      await service.resolveIncident(id);
      const resolvedAt = (await read(id)).resolvedAt;
      expect(resolvedAt).toBeInstanceOf(Date);
      await service.updateIncident({ id, title: "Outage (typo fixed)" });
      await service.addUpdate({ incidentId: id, message: "postmortem" });
      expect((await read(id)).resolvedAt).toEqual(resolvedAt);
      await service.addUpdate({
        incidentId: id,
        message: "back",
        statusChange: "monitoring",
      });
      expect((await read(id)).resolvedAt).toBeNull();
    });

    it("removing a status change re-derives the status", async () => {
      const { id } = await open();
      const update = await service.addUpdate({
        incidentId: id,
        message: "fixed",
        statusChange: "resolved",
      });
      await service.editUpdate({
        id: update.id,
        incidentId: id,
        statusChange: null,
      });
      const after = await read(id);
      expect(after.updates[0]?.statusChange).toBeUndefined();
      expect(after.status).toBe("investigating");
      expect(after.resolvedAt).toBeNull();
    });

    it("the migration fills the resolve time of already resolved incidents", async () => {
      const at = "2026-01-01T10:00:00.000Z";
      await testDb.pool.query(
        `INSERT INTO incidents (id, title, status, updated_at)
         VALUES ('a', 'a', 'resolved', '2026-03-01'), ('b', 'b', 'resolved', '2026-02-01'), ('c', 'c', 'investigating', now())`,
      );
      await testDb.pool.query(
        `INSERT INTO incident_updates (id, incident_id, message, status_change, created_at)
         VALUES ('u', 'a', 'done', 'resolved', $1)`,
        [at],
      );
      const backfill = readFileSync(
        resolve(migrationsFolder, "0010_lowly_triathlon.sql"),
        "utf8",
      ).split("--> statement-breakpoint")[1];
      await testDb.pool.query(backfill ?? "");
      const rows = await testDb.pool.query(
        `SELECT id, to_char(resolved_at, 'YYYY-MM-DD HH24:MI') AS at FROM incidents ORDER BY id`,
      );
      expect(rows.rows).toEqual([
        { id: "a", at: "2026-01-01 10:00" },
        { id: "b", at: "2026-02-01 00:00" },
        { id: "c", at: null },
      ]);
    });
  },
);
