import { describe, it, expect, mock } from "bun:test";
import { MaintenanceService } from "./service";
import type { MaintenanceChange } from "./automations";
import { createSystemDeletedCleanup } from "./system-deleted-cleanup";

/** Recording fake db: `delete(table).where(pred).returning(cols)` resolves `rows`. */
function createDeleteDb(rows: Array<{ maintenanceId: string }>) {
  const whereArgs: unknown[] = [];
  const deleteFn = mock(() => ({
    where: mock((condition: unknown) => {
      whereArgs.push(condition);
      return { returning: mock(() => Promise.resolve(rows)) };
    }),
  }));
  const tx = { delete: deleteFn };
  const db = { delete: deleteFn, transaction: (fn: (t: unknown) => unknown) => fn(tx) };
  return { db: db as unknown, deleteFn, whereArgs };
}

describe("MaintenanceService.removeSystemAssociations", () => {
  it("deletes the system's junction rows and returns the affected window ids", async () => {
    const { db, deleteFn } = createDeleteDb([
      { maintenanceId: "m-1" },
      { maintenanceId: "m-2" },
    ]);
    const service = new MaintenanceService(db as never);

    const affected = await service.removeSystemAssociations("sys-gone");

    expect(deleteFn).toHaveBeenCalledTimes(1);
    expect(affected).toEqual(["m-1", "m-2"]);
  });

  it("returns an empty list when no window referenced the system", async () => {
    const { db } = createDeleteDb([]);
    const service = new MaintenanceService(db as never);
    expect(await service.removeSystemAssociations("sys-none")).toEqual([]);
  });
});

describe("createSystemDeletedCleanup", () => {
  it("announces every affected window after removing the system", async () => {
    const removeSystemAssociations = mock(() =>
      Promise.resolve(["m-1", "m-2"]),
    );
    const onWindowChanged = mock((_change: MaintenanceChange) =>
      Promise.resolve(),
    );
    const cleanup = createSystemDeletedCleanup({
      service: { removeSystemAssociations },
      onWindowChanged,
    });

    await cleanup({ systemId: "sys-gone" });

    expect(removeSystemAssociations).toHaveBeenCalledWith("sys-gone");
    expect(onWindowChanged.mock.calls).toEqual([
      [{ maintenanceId: "m-1", systemIds: ["sys-gone"], action: "updated" }],
      [{ maintenanceId: "m-2", systemIds: ["sys-gone"], action: "updated" }],
    ]);
  });

  it("announces nothing when the system was in no window", async () => {
    const onWindowChanged = mock(() => Promise.resolve());
    const cleanup = createSystemDeletedCleanup({
      service: { removeSystemAssociations: async () => [] },
      onWindowChanged,
    });
    await cleanup({ systemId: "sys-none" });
    expect(onWindowChanged).not.toHaveBeenCalled();
  });
});
