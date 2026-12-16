import { describe, expect, it } from "bun:test";
import type { DashboardWidgetSnapshotReadArgs } from "@checkstack/dashboards-backend-api";
import type { MaintenanceWithSystems } from "@checkstack/maintenance-common";
import {
  buildUpcomingMaintenanceFrame,
  upcomingMaintenanceWidgetReader,
} from "./dashboard-snapshot-readers";

function maintenance(
  id: string,
  overrides: Partial<MaintenanceWithSystems> = {},
): MaintenanceWithSystems {
  return {
    id,
    title: `Window ${id}`,
    suppressNotifications: false,
    status: "scheduled",
    startAt: new Date("2026-02-01T10:00:00Z"),
    endAt: new Date("2026-02-01T12:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    systemIds: ["sys-ok", "sys-hidden"],
    ...overrides,
  };
}

function args({
  maintenances,
  readableMaintenances,
  readableSystems,
}: {
  maintenances: MaintenanceWithSystems[];
  readableMaintenances: string[];
  readableSystems: string[];
}): DashboardWidgetSnapshotReadArgs {
  const clients = {
    listMaintenances: async ({ limit = 20, offset = 0 }: { limit?: number; offset?: number } = {}) => ({
      items: maintenances.slice(offset, offset + limit),
      total: maintenances.length,
      limit,
      offset,
    }),
    getEntities: async () => ({
      systems: [
        { id: "sys-ok", name: "Checkout" },
        { id: "sys-hidden", name: "Secret payroll" },
      ],
      groups: [],
    }),
  };
  return {
    widgetId: "maintenance.dashboard.upcoming",
    timeRange: { from: new Date(0), to: new Date(1) },
    readableSystemIds: async (ids) =>
      ids.filter((id) => readableSystems.includes(id)),
    gate: async ({ ids }) => ids.filter((id) => readableMaintenances.includes(id)),
    readIssues: async () => [],
    rpcClient: {
      forPlugin: () => clients,
    } as unknown as DashboardWidgetSnapshotReadArgs["rpcClient"],
  };
}

describe("buildUpcomingMaintenanceFrame", () => {
  it("keeps only scheduled windows, soonest first, capped", () => {
    const frame = buildUpcomingMaintenanceFrame({
      maintenances: [
        maintenance("b", { startAt: new Date("2026-03-01T00:00:00Z") }),
        maintenance("a", { startAt: new Date("2026-02-01T00:00:00Z") }),
        maintenance("c", { status: "in_progress" }),
      ],
      systemNames: new Map(),
      limit: 5,
    });
    expect(frame.rows.map((r) => r.title)).toEqual(["Window a", "Window b"]);
  });
});

describe("upcomingMaintenanceWidgetReader", () => {
  it("shows only maintenances the creator may read and only readable system names", async () => {
    const result = await upcomingMaintenanceWidgetReader.read(
      args({
        maintenances: [maintenance("m1"), maintenance("m2")],
        readableMaintenances: ["m1"],
        readableSystems: ["sys-ok"],
      }),
    );
    if (result.status !== "ok") throw new Error("expected ok");
    const [frame] = result.frames;
    if (frame?.kind !== "table") throw new Error("expected a table");
    expect(frame.rows).toHaveLength(1);
    expect(frame.rows[0]?.title).toBe("Window m1");
    expect(frame.rows[0]?.systems).toBe("Checkout");
    const json = JSON.stringify(result);
    expect(json).not.toContain("Secret payroll");
    expect(json).not.toContain("Window m2");
  });

  it("serves nothing for a creator with no maintenance grant", async () => {
    const result = await upcomingMaintenanceWidgetReader.read(
      args({
        maintenances: [maintenance("m1")],
        readableMaintenances: [],
        readableSystems: ["sys-ok"],
      }),
    );
    if (result.status !== "ok") throw new Error("expected ok");
    const [frame] = result.frames;
    if (frame?.kind !== "table") throw new Error("expected a table");
    expect(frame.rows).toEqual([]);
  });
});
