import { describe, it, expect, mock } from "bun:test";
import { getTableName } from "drizzle-orm";
import { removeSystemAnomalyData } from "./system-deleted-cleanup";

/** Fake db: records which tables were deleted from; one select of anomaly ids. */
function createFakeDb({ anomalyIds }: { anomalyIds: string[] }) {
  const deletedFrom: string[] = [];
  const db = {
    select: mock(() => ({
      from: () => ({
        where: () => Promise.resolve(anomalyIds.map((id) => ({ id }))),
      }),
    })),
    delete: mock((table: Parameters<typeof getTableName>[0]) => ({
      where: () => {
        deletedFrom.push(getTableName(table));
        return Promise.resolve();
      },
    })),
  };
  return { db: db as never, deletedFrom };
}

describe("removeSystemAnomalyData", () => {
  it("removes the system's anomalies through the entity writer and clears every other table", async () => {
    const { db, deletedFrom } = createFakeDb({ anomalyIds: ["a-1", "a-2"] });
    const removed: string[] = [];
    const invalidateAnomalies = mock(() => Promise.resolve(0));
    const invalidateBaselines = mock(() => Promise.resolve(0));

    await removeSystemAnomalyData({
      db,
      entityWriter: {
        write: async ({ apply }) => apply({ tx: db }),
        remove: async ({ id, apply }) => {
          removed.push(id);
          await apply({ tx: db });
        },
      },
      cache: { invalidateAnomalies, invalidateBaselines },
      systemId: "sys-gone",
    });

    expect(removed).toEqual(["a-1", "a-2"]);
    expect(deletedFrom).toEqual([
      "anomalies",
      "anomalies",
      "anomaly_baselines",
      "anomaly_assignments",
      "anomaly_notification_mutes",
    ]);
    expect(invalidateAnomalies).toHaveBeenCalledTimes(1);
    expect(invalidateBaselines).toHaveBeenCalledTimes(1);
  });

  it("still clears baselines, overrides and mutes when no anomaly is open", async () => {
    const { db, deletedFrom } = createFakeDb({ anomalyIds: [] });
    await removeSystemAnomalyData({
      db,
      entityWriter: { write: async () => {}, remove: async () => {} },
      cache: {
        invalidateAnomalies: async () => 0,
        invalidateBaselines: async () => 0,
      },
      systemId: "sys-gone",
    });
    expect(deletedFrom).toEqual([
      "anomaly_baselines",
      "anomaly_assignments",
      "anomaly_notification_mutes",
    ]);
  });
});
