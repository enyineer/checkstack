import { describe, expect, it, mock } from "bun:test";
import { SYSTEM_SITUATION_CHANGED } from "@checkstack/catalog-common";
import {
  MAINTENANCE_UPDATED,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";
import type { SignalService } from "@checkstack/signal-common";
import {
  buildMaintenanceActivity,
  buildMaintenanceSituation,
  relaySystemSituationChanges,
} from "./system-hub";

function maintenance(
  overrides: Partial<MaintenanceWithSystems> & { id: string },
): MaintenanceWithSystems {
  return {
    title: "DB upgrade",
    suppressNotifications: false,
    status: "scheduled",
    startAt: new Date("2026-02-01T00:00:00Z"),
    endAt: new Date("2026-02-01T02:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    systemIds: ["sys-1"],
    ...overrides,
  };
}

describe("buildMaintenanceSituation", () => {
  it("lists scheduled windows without forcing a status", () => {
    const part = buildMaintenanceSituation({
      maintenances: [maintenance({ id: "m1" })],
    });
    expect(part.maintenances).toEqual([
      {
        id: "m1",
        title: "DB upgrade",
        status: "scheduled",
        startsAt: new Date("2026-02-01T00:00:00Z"),
        endsAt: new Date("2026-02-01T02:00:00Z"),
        href: "/maintenance/m1",
      },
    ]);
    expect(part.status).toBeUndefined();
  });

  it("a running window reports the maintenance status since its start", () => {
    const part = buildMaintenanceSituation({
      maintenances: [
        maintenance({ id: "m1" }),
        maintenance({
          id: "m2",
          status: "in_progress",
          startAt: new Date("2026-01-05T00:00:00Z"),
        }),
      ],
    });
    expect(part.status).toEqual({
      status: "maintenance",
      since: new Date("2026-01-05T00:00:00Z"),
      sinceEnvironmentId: null,
      environments: [],
    });
  });
});

describe("buildMaintenanceActivity", () => {
  it("merges created and status-change entries newest first", () => {
    const items = buildMaintenanceActivity({
      created: [
        { id: "m1", title: "DB upgrade", createdAt: new Date("2026-01-01") },
      ],
      statusChanges: [
        {
          updateId: "u1",
          maintenanceId: "m1",
          title: "DB upgrade",
          statusChange: "in_progress",
          createdAt: new Date("2026-02-01"),
        },
      ],
      limit: 10,
    });
    expect(items.map((i) => i.title)).toEqual([
      "Maintenance started: DB upgrade",
      "Maintenance scheduled: DB upgrade",
    ]);
    expect(items[0]).toMatchObject({
      id: "maintenance:update:u1",
      kind: "maintenance",
      status: "maintenance",
    });
  });
});

describe("relaySystemSituationChanges", () => {
  it("re-announces each affected system once after a maintenance.updated broadcast", async () => {
    const broadcast = mock(
      async (_args: { signal: unknown; payload: unknown }) => {},
    );
    const sendToUser = mock(async () => {});
    const relayed = relaySystemSituationChanges({
      broadcast,
      sendToUser,
    } as unknown as SignalService);

    await relayed.broadcast({
      signal: MAINTENANCE_UPDATED,
      payload: {
        maintenanceId: "m1",
        systemIds: ["sys-1", "sys-2", "sys-1"],
        action: "updated",
      },
    });

    expect(broadcast.mock.calls.map((call) => call[0].signal)).toEqual([
      MAINTENANCE_UPDATED,
      SYSTEM_SITUATION_CHANGED,
      SYSTEM_SITUATION_CHANGED,
    ]);
    expect(
      broadcast.mock.calls.slice(1).map((call) => call[0].payload),
    ).toEqual([
      { systemId: "sys-1", sourceId: "maintenance" },
      { systemId: "sys-2", sourceId: "maintenance" },
    ]);
  });

  it("passes other signals and methods through untouched", async () => {
    const broadcast = mock(
      async (_args: { signal: unknown; payload: unknown }) => {},
    );
    const sendToUser = mock(async () => {});
    const relayed = relaySystemSituationChanges({
      broadcast,
      sendToUser,
    } as unknown as SignalService);

    await relayed.broadcast({
      signal: SYSTEM_SITUATION_CHANGED,
      payload: { systemId: "sys-1" },
    });
    await relayed.sendToUser({
      signal: SYSTEM_SITUATION_CHANGED,
      userId: "u1",
      payload: {
        systemId: "sys-1",
      },
    });
    expect(broadcast).toHaveBeenCalledTimes(1);
    expect(sendToUser).toHaveBeenCalledTimes(1);
  });
});
