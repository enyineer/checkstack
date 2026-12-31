import { describe, expect, it } from "bun:test";
import { dashboardsContract } from "@checkstack/dashboards-common";
import { DashboardService } from "./service";

/**
 * `updateDashboard` through the contract's own input: naming the refresh
 * interval keeps the stored time range (and the other way round).
 */
describe("updateDashboard keeps the settings it leaves out", () => {
  const stored = {
    id: "d1",
    systemId: null,
    title: "Ops",
    description: null,
    tags: [],
    panels: [],
    visibility: "team",
    visibleRoleIds: [],
    settings: { timeRange: { from: "now-30d", to: "now" }, refreshSeconds: 60 },
    createdBy: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };

  function serviceOver() {
    const written: Array<Record<string, unknown>> = [];
    const chain = (rows: unknown[]) => {
      const c: Record<string, unknown> = {
        then: (resolve: (v: unknown) => unknown) => Promise.resolve(rows).then(resolve),
        where: () => c,
        returning: () => Promise.resolve(rows),
      };
      return c;
    };
    const db = {
      select: () => ({ from: () => chain([stored]) }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          written.push(values);
          return chain([{ ...stored, ...values }]);
        },
      }),
    };
    return { service: new DashboardService(db as never), written };
  }

  it("a new refresh interval keeps the stored time range", async () => {
    const { service, written } = serviceOver();
    const input = dashboardsContract.updateDashboard["~orpc"].inputSchema!.parse({
      id: "11111111-1111-4111-8111-111111111111",
      settings: { refreshSeconds: 30 },
    }) as Parameters<DashboardService["update"]>[0]["input"];
    await service.update({ input });
    expect(written[0]!.settings).toEqual({
      timeRange: { from: "now-30d", to: "now" },
      refreshSeconds: 30,
    });
  });

  it("a new time range keeps the stored refresh interval", async () => {
    const { service, written } = serviceOver();
    const input = dashboardsContract.updateDashboard["~orpc"].inputSchema!.parse({
      id: "11111111-1111-4111-8111-111111111111",
      settings: { timeRange: { from: "now-1h", to: "now" } },
    }) as Parameters<DashboardService["update"]>[0]["input"];
    await service.update({ input });
    expect(written[0]!.settings).toEqual({
      timeRange: { from: "now-1h", to: "now" },
      refreshSeconds: 60,
    });
  });
});
