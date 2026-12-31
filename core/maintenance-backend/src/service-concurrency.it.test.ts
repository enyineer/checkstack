/**
 * Two writers on one maintenance window, against a REAL Postgres: a mocked db
 * cannot show what concurrent transactions do.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { MaintenanceService } from "./service";
import { runStatusTransitions } from "./status-transitions";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const HOUR = 3_600_000;
const fromNow = (hours: number) => new Date(Date.now() + hours * HOUR);

describe.skipIf(!isIntegrationEnabled())(
  "maintenance writes by two writers (shared Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let service: MaintenanceService;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      service = new MaintenanceService(testDb.db);
    });
    afterAll(async () => {
      await testDb?.dispose();
    });
    beforeEach(async () => {
      await testDb.pool.query(
        `TRUNCATE maintenances, maintenance_updates CASCADE`,
      );
    });

    const window = (startAt = fromNow(1), endAt = fromNow(2)) =>
      service.createMaintenance({
        title: "Upgrade",
        suppressNotifications: false,
        startAt,
        endAt,
        systemIds: ["sys"],
      });
    const read = async (id: string) => {
      const found = await service.getMaintenance(id);
      if (!found) throw new Error("the window is gone");
      return found;
    };

    it("two concurrent closes write one entry", async () => {
      const { id } = await window();
      const outcomes = await Promise.all([
        service.closeMaintenance(id),
        service.closeMaintenance(id),
      ]);
      expect(outcomes.map((o) => o?.outcome).toSorted()).toEqual([
        "alreadyCompleted",
        "closed",
      ]);
      expect((await read(id)).updates).toHaveLength(1);
    });

    it("closing a canceled window leaves it canceled", async () => {
      const { id } = await window();
      await service.addUpdate({
        maintenanceId: id,
        message: "off",
        statusChange: "cancelled",
      });
      expect((await service.closeMaintenance(id))?.outcome).toBe("cancelled");
      expect((await read(id)).status).toBe("cancelled");
      expect((await read(id)).updates).toHaveLength(1);
    });

    it("two concurrent edits both stay in the history", async () => {
      const { id } = await window();
      const update = await service.addUpdate({
        maintenanceId: id,
        message: "v1",
      });
      await Promise.all(
        ["v2", "v3"].map((message) =>
          service.editUpdate({ id: update.id, maintenanceId: id, message }),
        ),
      );
      const [edited] = (await read(id)).updates;
      expect(edited?.editHistory).toHaveLength(2);
    });

    it("refuses an update that would end the window before it starts", async () => {
      const { id, startAt, endAt } = await window();
      await expect(
        service.updateMaintenance({ id, endAt: fromNow(0.5) }),
      ).rejects.toThrow("End date must be after start date");
      await expect(
        service.updateMaintenance({ id, startAt: fromNow(3) }),
      ).rejects.toThrow("End date must be after start date");
      await expect(window(fromNow(2), fromNow(1))).rejects.toThrow(
        "End date must be after start date",
      );
      const after = await read(id);
      expect([after.startAt, after.endAt]).toEqual([startAt, endAt]);
    });

    it("removing a status change re-derives the status", async () => {
      const { id } = await window();
      const update = await service.addUpdate({
        maintenanceId: id,
        message: "off",
        statusChange: "cancelled",
      });
      await service.editUpdate({
        id: update.id,
        maintenanceId: id,
        statusChange: null,
      });
      const after = await read(id);
      expect(after.status).toBe("scheduled");
      expect(after.updates[0]?.statusChange).toBeUndefined();
    });

    it("the job leaves a window canceled after it was read", async () => {
      const { id } = await window(fromNow(-1), fromNow(1));
      await runStatusTransitions({
        service: Object.assign(Object.create(service), {
          getMaintenancesToStart: async () => {
            const due = await service.getMaintenancesToStart();
            await service.addUpdate({
              maintenanceId: id,
              message: "off",
              statusChange: "cancelled",
            });
            return due;
          },
        }),
        entityHandle: undefined,
        aftermath: { changed: async () => {} },
        logger: createMockLogger(),
      });
      expect((await read(id)).status).toBe("cancelled");
    });
  },
);
