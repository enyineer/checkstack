import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { adminPersona, cleanup, mockApi, renderPlugin } from "@checkstack/test-utils-frontend";
import type { StatusKind } from "@checkstack/common";
import type { System } from "@checkstack/catalog-common";
import { MaintenanceApi, type MaintenanceWithSystems } from "@checkstack/maintenance-common";
import { SystemMaintenanceBadge } from "./SystemMaintenanceBadge";

afterEach(() => cleanup());

const at = new Date("2026-01-01T00:00:00Z");
const system: System = {
  id: "9645b47a-9dce-47d3-9313-4c36e7913509",
  name: "Shop",
  description: null,
  metadata: {},
  createdAt: at,
  updatedAt: at,
};
const active: MaintenanceWithSystems = {
  id: "m-1",
  title: "Upgrade",
  suppressNotifications: true,
  status: "in_progress",
  startAt: at,
  endAt: at,
  createdAt: at,
  updatedAt: at,
  systemIds: [system.id],
};

const renderBadge = async (context: { resolvedStatus?: StatusKind; statusShown?: boolean }) => {
  const view = await renderPlugin({
    ui: (
      <>
        <SystemMaintenanceBadge system={system} {...context} />
        <span>end</span>
      </>
    ),
    as: adminPersona(),
    apis: [
      mockApi(MaintenanceApi, {
        getMaintenancesForSystem: async () => [active],
      }),
    ],
  });
  await view.findByText("end");
  return view;
};

describe("SystemMaintenanceBadge", () => {
  it("adds nothing beside a status that already says Maintenance", async () => {
    const view = await renderBadge({ resolvedStatus: "maintenance", statusShown: true });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.queryByText(/maintenance/i)).toBeNull();
  });

  it("tells about the maintenance beside any other status, or without one", async () => {
    const beside = await renderBadge({ resolvedStatus: "down", statusShown: true });
    expect(await beside.findByText(/maintenance/i)).toBeTruthy();
    cleanup();
    const alone = await renderBadge({ resolvedStatus: "maintenance", statusShown: false });
    expect(await alone.findByText(/maintenance/i)).toBeTruthy();
  });
});
