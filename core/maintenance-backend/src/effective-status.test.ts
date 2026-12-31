import { describe, it, expect, mock } from "bun:test";
import { PgDialect } from "drizzle-orm/pg-core";
import { MaintenanceService } from "./service";
import {
  deriveEffectiveStatus,
  effectiveStatusPredicate,
} from "./effective-status";

const NOW = new Date("2026-12-17T12:00:00.000Z");
const before = new Date("2026-12-17T11:00:00.000Z");
const after = new Date("2026-12-17T13:00:00.000Z");

describe("deriveEffectiveStatus", () => {
  it("a scheduled window whose start has passed reads in_progress", () => {
    expect(
      deriveEffectiveStatus({ status: "scheduled", startAt: before, endAt: after, now: NOW }),
    ).toBe("in_progress");
  });

  it("a scheduled window that has not started yet stays scheduled", () => {
    expect(
      deriveEffectiveStatus({ status: "scheduled", startAt: after, endAt: new Date(after.getTime() + 3_600_000), now: NOW }),
    ).toBe("scheduled");
  });

  it("starting exactly now counts as started", () => {
    expect(
      deriveEffectiveStatus({ status: "scheduled", startAt: NOW, endAt: after, now: NOW }),
    ).toBe("in_progress");
  });

  it("a scheduled or in-progress window past its end reads completed", () => {
    for (const status of ["scheduled", "in_progress"] as const) {
      expect(
        deriveEffectiveStatus({ status, startAt: new Date(before.getTime() - 3_600_000), endAt: before, now: NOW }),
      ).toBe("completed");
    }
  });

  it("an in-progress window inside its range stays in_progress", () => {
    expect(
      deriveEffectiveStatus({ status: "in_progress", startAt: before, endAt: after, now: NOW }),
    ).toBe("in_progress");
  });

  it("a cancelled or completed window never changes (closed by a person)", () => {
    expect(
      deriveEffectiveStatus({ status: "cancelled", startAt: before, endAt: after, now: NOW }),
    ).toBe("cancelled");
    expect(
      deriveEffectiveStatus({ status: "completed", startAt: before, endAt: after, now: NOW }),
    ).toBe("completed");
  });

  it("a window completed early stays completed inside its range", () => {
    expect(
      deriveEffectiveStatus({ status: "completed", startAt: before, endAt: after, now: NOW }),
    ).toBe("completed");
  });
});

/** Recording db that answers the n-th select with the n-th row set. */
function createDb(resultsByCall: unknown[][]) {
  let callIndex = 0;
  const select = mock(() => {
    const rows = resultsByCall[callIndex] ?? [];
    callIndex += 1;
    const limit = mock(() => Promise.resolve(rows));
    const where = mock(() => {
      const orderBy = mock(() => Object.assign(Promise.resolve(rows), { limit }));
      return Object.assign(Promise.resolve(rows), { limit, orderBy });
    });
    return { from: mock(() => Object.assign(Promise.resolve(rows), { where })) };
  });
  const transaction = mock((fn: (tx: { select: typeof select }) => unknown) =>
    Promise.resolve(fn({ select })),
  );
  return { select, transaction } as never;
}

const startedRow = () => {
  const now = Date.now();
  return {
    id: "m-1",
    title: "DB upgrade",
    description: null,
    suppressNotifications: false,
    // Stored as scheduled: the job that flips it has not run yet.
    status: "scheduled" as const,
    startAt: new Date(now - 60_000),
    endAt: new Date(now + 3_600_000),
    createdAt: new Date(now - 3_600_000),
    updatedAt: new Date(now - 3_600_000),
  };
};

describe("maintenance reads derive the effective status", () => {
  it("listMaintenances reports a started-but-still-scheduled window as in_progress", async () => {
    const service = new MaintenanceService(
      createDb([[startedRow()], [{ maintenanceId: "m-1", systemId: "sys-a" }]]),
    );
    const [item] = await service.listMaintenances({ includeCompleted: true });
    expect(item?.status).toBe("in_progress");
  });

  it("getMaintenance reports a started-but-still-scheduled window as in_progress", async () => {
    const service = new MaintenanceService(
      createDb([[startedRow()], [{ systemId: "sys-a" }], [], []]),
    );
    const detail = await service.getMaintenance("m-1");
    expect(detail?.status).toBe("in_progress");
  });

  it("getMaintenancesForSystem reports a started-but-still-scheduled window as in_progress", async () => {
    const service = new MaintenanceService(
      createDb([
        [{ maintenanceId: "m-1" }],
        [startedRow()],
        [{ maintenanceId: "m-1", systemId: "sys-a" }],
      ]),
    );
    const [item] = await service.getMaintenancesForSystem("sys-a");
    expect(item?.status).toBe("in_progress");
  });
});

describe("effectiveStatusPredicate (the SQL twin of deriveEffectiveStatus)", () => {
  const render = (status: Parameters<typeof effectiveStatusPredicate>[0]["status"]) =>
    new PgDialect().sqlToQuery(effectiveStatusPredicate({ status, now: NOW }));

  it("in_progress also selects a scheduled window that has started and not ended", () => {
    const { sql, params } = render("in_progress");
    expect(params).toContain("in_progress");
    expect(params).toContain("scheduled");
    expect(params.filter((p) => p instanceof Date || typeof p === "string" && p.startsWith("2026-12-17")).length).toBeGreaterThanOrEqual(2);
    expect(sql).toContain('"end_at" >');
    expect(sql).toContain('"start_at" <=');
  });

  it("completed also selects an open window whose end has passed", () => {
    const { sql, params } = render("completed");
    expect(params).toEqual(
      expect.arrayContaining(["completed", "scheduled", "in_progress"]),
    );
    expect(sql).toContain('"end_at" <=');
  });

  it("scheduled only selects a window that has not started", () => {
    const { sql } = render("scheduled");
    expect(sql).toContain('"start_at" >');
  });

  it("cancelled is the stored cancelled status only", () => {
    expect(render("cancelled").params).toEqual(["cancelled"]);
  });
});
