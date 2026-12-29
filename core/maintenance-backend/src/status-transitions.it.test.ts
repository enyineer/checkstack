/**
 * What the status-transition job and later timeline edits do to a window whose
 * new times put it back to `scheduled`, against a REAL Postgres: the status is
 * re-derived from the timeline in SQL, which a mocked db cannot show.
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
import type { EntityHandle } from "@checkstack/automation-backend-api";
import type { EmitHookFn } from "@checkstack/backend-api";
import { maintenanceHooks } from "@checkstack/maintenance-common";
import type { MaintenanceEntityState } from "./entity";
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
  "a rescheduled window and its timeline (shared Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let service: MaintenanceService;
    let hooks: string[];
    let told: unknown[];
    const logger = createMockLogger();
    const emitHook: EmitHookFn = async ({ hook }) => {
      hooks.push(hook.id);
    };
    const windowHooks = () =>
      hooks.filter((id) => id.startsWith("maintenance.window."));

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      service = new MaintenanceService(testDb.db);
      service.attachHooks({ emitHook, logger });
    });
    afterAll(async () => {
      await testDb?.dispose();
    });
    beforeEach(async () => {
      hooks = [];
      told = [];
      await testDb.pool.query(
        `TRUNCATE maintenances, maintenance_updates CASCADE`,
      );
    });

    const runJob = (entityHandle?: EntityHandle<MaintenanceEntityState>) =>
      runStatusTransitions({
        service,
        entityHandle,
        aftermath: {
          changed: async ({ verb }) => {
            told.push(verb);
          },
        },
        logger,
      });
    const read = async (id: string) => {
      const detail = await service.getMaintenance(id);
      if (!detail) throw new Error("the window is gone");
      return detail;
    };
    const storedStatus = async (id: string) =>
      (await service.getManyEntityStates([id]))[id]?.status;
    const entry = async (id: string, message: string) => {
      const found = (await read(id)).updates.find((u) => u.message === message);
      if (!found) throw new Error(`no entry "${message}"`);
      return found;
    };
    const suppressed = () =>
      service.hasActiveMaintenanceWithSuppression("sys");

    /** A window that started two hours ago, started by the job. */
    const startedWindow = async () => {
      const { id } = await service.createMaintenance({
        title: "Upgrade",
        suppressNotifications: true,
        startAt: fromNow(-2),
        endAt: fromNow(1),
        systemIds: ["sys"],
      });
      await runJob();
      expect(await storedStatus(id)).toBe("in_progress");
      expect(await suppressed()).toBe(true);
      return id;
    };
    const RESCHEDULED = "Maintenance rescheduled";
    const STARTED = "Maintenance started automatically";

    const nextWeek = async () => {
      const id = await startedWindow();
      await service.updateMaintenance({
        id,
        startAt: fromNow(168),
        endAt: fromNow(170),
      });
      expect(await suppressed()).toBe(false);
      return id;
    };

    it("removing the entry of a move to next week does not start the window again", async () => {
      const id = await nextWeek();
      await service.deleteUpdate((await entry(id, RESCHEDULED)).id, id);
      expect(await storedStatus(id)).toBe("scheduled");
      expect(await suppressed()).toBe(false);
    });

    it("dating that entry before the old start does not start it either", async () => {
      const id = await nextWeek();
      await service.editUpdate({
        id: (await entry(id, RESCHEDULED)).id,
        maintenanceId: id,
        createdAt: fromNow(-5),
      });
      expect(await storedStatus(id)).toBe("scheduled");
      expect(await suppressed()).toBe(false);
    });

    it("undoing a later cancel or close returns to the new schedule, not the old start", async () => {
      for (const statusChange of ["cancelled", "completed"] as const) {
        const id = await nextWeek();
        await service.deleteUpdate((await entry(id, RESCHEDULED)).id, id);
        const update = await service.addUpdate({
          maintenanceId: id,
          message: "x",
          statusChange,
        });
        expect(await storedStatus(id)).toBe(statusChange);
        await service.deleteUpdate(update.id, id);
        expect(await storedStatus(id)).toBe("scheduled");
        expect(await suppressed()).toBe(false);
      }
    });

    it("a moved window can still be started early by a status update", async () => {
      const id = await nextWeek();
      await service.addUpdate({
        maintenanceId: id,
        message: "We start now",
        statusChange: "in_progress",
      });
      await service.editUpdate({
        id: (await entry(id, STARTED)).id,
        maintenanceId: id,
        createdAt: fromNow(-3),
      });
      expect(await storedStatus(id)).toBe("in_progress");
      expect(await suppressed()).toBe(true);
    });

    const reopened = async () => {
      const id = await startedWindow();
      await service.closeMaintenance(id, "Done");
      await service.updateMaintenance({ id, endAt: fromNow(3) });
      expect(await storedStatus(id)).toBe("scheduled");
      hooks = [];
      await runJob();
      expect(await storedStatus(id)).toBe("in_progress");
      expect(windowHooks()).toEqual([maintenanceHooks.windowStarted.id]);
      return id;
    };

    it("a reopened window starts when it was reopened, so it stays running through timeline edits", async () => {
      const id = await reopened();
      const latest = (await read(id)).updates
        .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .at(-1);
      expect(latest).toMatchObject({
        message: STARTED,
        statusChange: "in_progress",
      });
      // Fresh news: the old start was two hours ago.
      expect(Date.now() - (latest?.createdAt.getTime() ?? 0)).toBeLessThan(60_000);

      hooks = [];
      await service.editUpdate({
        id: (await entry(id, "Done")).id,
        maintenanceId: id,
        createdAt: fromNow(-1),
      });
      await service.deleteUpdate((await entry(id, "Done")).id, id);
      await service.deleteUpdate((await entry(id, RESCHEDULED)).id, id);
      expect(await storedStatus(id)).toBe("in_progress");
      expect(windowHooks()).toEqual([]);
      expect(await service.getMaintenancesToStart()).toEqual([]);
    });

    it("removing the entry of a reopening before the job ran keeps it reopened", async () => {
      const id = await startedWindow();
      await service.closeMaintenance(id);
      await service.updateMaintenance({ id, endAt: fromNow(3) });
      await service.deleteUpdate((await entry(id, RESCHEDULED)).id, id);
      expect(await storedStatus(id)).toBe("scheduled");
      await runJob();
      expect(await storedStatus(id)).toBe("in_progress");
    });

    it("an end moved before the last start still closes the timeline", async () => {
      const id = await reopened();
      await service.updateMaintenance({ id, endAt: fromNow(-1) });
      await runJob();
      expect(await storedStatus(id)).toBe("completed");
      hooks = [];
      await service.deleteUpdate((await entry(id, "Done")).id, id);
      expect(await storedStatus(id)).toBe("completed");
      expect(windowHooks()).toEqual([]);
    });

    it("correcting the time of a start made after the move keeps the window running", async () => {
      const id = await nextWeek();
      const started = await service.addUpdate({
        maintenanceId: id,
        message: "We start now",
        statusChange: "in_progress",
      });
      hooks = [];
      for (const hours of [-0.1, -3]) {
        await service.editUpdate({
          id: started.id,
          maintenanceId: id,
          createdAt: fromNow(hours),
          statusChange: "in_progress",
        });
        expect(await storedStatus(id)).toBe("in_progress");
      }
      await service.deleteUpdate((await entry(id, RESCHEDULED)).id, id);
      expect(await storedStatus(id)).toBe("in_progress");
      expect(await suppressed()).toBe(true);
      expect(windowHooks()).toEqual([]);
    });

    it("correcting the automatic start of a reopened window keeps it running", async () => {
      const id = await reopened();
      const started = (await read(id)).updates
        .filter((update) => update.message === STARTED)
        .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      hooks = [];
      await service.editUpdate({
        id: started?.id ?? "",
        maintenanceId: id,
        createdAt: fromNow(-1),
      });
      expect(await storedStatus(id)).toBe("in_progress");
      expect(windowHooks()).toEqual([]);
    });

    it("leaves a window alone that is moved after the job has read it", async () => {
      const { id } = await service.createMaintenance({
        title: "Upgrade",
        suppressNotifications: true,
        startAt: fromNow(-0.01),
        endAt: fromNow(1),
        systemIds: ["sys"],
      });
      const [due] = await service.getMaintenancesToStart();
      if (!due) throw new Error("the window is not due");
      await service.updateMaintenance({
        id,
        startAt: fromNow(168),
        endAt: fromNow(170),
      });
      hooks = [];
      const read = service.getMaintenancesToStart;
      service.getMaintenancesToStart = async () => [due];
      try {
        await runJob();
      } finally {
        service.getMaintenancesToStart = read;
      }
      expect(await storedStatus(id)).toBe("scheduled");
      expect(await suppressed()).toBe(false);
      expect(hooks).toEqual([]);
      expect(told).toEqual([]);
    });

    it("does not report a move made by a person as its own change", async () => {
      const { id } = await service.createMaintenance({
        title: "Upgrade",
        suppressNotifications: true,
        startAt: fromNow(-0.01),
        endAt: fromNow(1),
        systemIds: ["sys"],
      });
      const reported: string[] = [];
      let afterSnapshot = async () => {};
      // The order of the real handle: read the state, write, compare.
      const handle = {
        mutate: async ({
          id,
          apply,
        }: {
          id: string;
          apply: () => Promise<MaintenanceEntityState>;
        }) => {
          const before = (await service.getManyEntityStates([id]))[id];
          await afterSnapshot();
          const after = await apply();
          if (!Bun.deepEquals(before, after)) reported.push(after.status);
          return after;
        },
      } as unknown as EntityHandle<MaintenanceEntityState>;

      afterSnapshot = async () => {
        await service.updateMaintenance({
          id,
          startAt: fromNow(168),
          endAt: fromNow(170),
        });
      };
      await runJob(handle);
      expect(await storedStatus(id)).toBe("scheduled");
      expect(reported).toEqual([]);
      expect(told).toEqual([]);

      // A start of its own is reported.
      afterSnapshot = async () => {};
      await service.updateMaintenance({ id, startAt: fromNow(-0.01) });
      await runJob(handle);
      expect(await storedStatus(id)).toBe("in_progress");
      expect(reported).toEqual(["in_progress"]);
    });

    it("tells followers once that a window started", async () => {
      await service.createMaintenance({
        title: "Upgrade",
        suppressNotifications: true,
        startAt: fromNow(-0.01),
        endAt: fromNow(1),
        systemIds: ["sys"],
      });
      await runJob();
      await runJob();
      expect(told).toEqual(["started"]);
    });

    it("a window that starts on time is dated at its planned start", async () => {
      const id = await startedWindow();
      const { startAt } = await read(id);
      expect((await entry(id, STARTED)).createdAt).toEqual(startAt);
    });
  },
);
