import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
  type Persona,
} from "@checkstack/test-utils-frontend";
import { filterReadableExtensions } from "@checkstack/frontend-api";
import { CatalogApi, type System } from "@checkstack/catalog-common";
import { maintenanceAccess } from "@checkstack/maintenance-common";
import { MaintenanceApi } from "./api";
import maintenancePlugin from "./index";
import { SystemMaintenanceSection } from "./components/SystemMaintenanceSection";
import { DashboardUpcomingMaintenances } from "./components/DashboardUpcomingMaintenances";
import { MaintenancesPage } from "./pages/MaintenancesPage";

afterEach(() => cleanup());

const system: System = {
  id: "sys-1",
  name: "Checkout",
  description: null,
  metadata: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-01T00:00:00Z"),
};

const tabContext = {
  system,
  situation: undefined,
  environmentId: null,
  canManageSystem: false,
  subPath: null,
};

const reader = () =>
  userPersona({ rules: [maintenanceAccess.maintenance.read.qualifiedId] });
const nobody = () => userPersona({ rules: [] });

const failing = () =>
  mockApi(MaintenanceApi, {
    listMaintenances: async () => {
      throw new Error("backend down");
    },
  });

const empty = () =>
  mockApi(MaintenanceApi, {
    listMaintenances: async () => ({ items: [], total: 0, limit: 100, offset: 0 }),
  });

const catalog = () =>
  mockApi(CatalogApi, {
    listSystems: async () => ({ systems: [system] }),
    getEntities: async () => ({ systems: [system], groups: [] }),
  });

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const maintenanceCalls = (calls: { pluginId: string }[]) =>
  calls.filter((call) => call.pluginId === MaintenanceApi.pluginId).length;

describe("Maintenances list page", () => {
  it("shows a failed read as an error, never as 'No planned maintenance'", async () => {
    const view = await renderPlugin({
      ui: <MaintenancesPage />,
      as: reader(),
      apis: [failing(), catalog()],
    });
    expect(await view.findByText("Could not load the maintenance windows.")).toBeTruthy();
    expect(view.queryByText(/No planned maintenance/)).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <MaintenancesPage />,
      as: reader(),
      apis: [empty(), catalog()],
    });
    expect(await view.findByText("No planned maintenance")).toBeTruthy();
  });

  it("never calls the list or claims an all-clear for a caller who may not read", async () => {
    const view = await renderPlugin({
      ui: <MaintenancesPage />,
      as: nobody(),
      apis: [empty(), catalog()],
    });
    await settle();
    expect(view.queryByText(/No planned maintenance/)).toBeNull();
    expect(maintenanceCalls(view.calls)).toBe(0);
  });
});

describe("System hub maintenance section", () => {
  it("shows a failed read as an error, never as 'No maintenance history'", async () => {
    const view = await renderPlugin({
      ui: <SystemMaintenanceSection {...tabContext} />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText("Could not load the maintenance windows.")).toBeTruthy();
    expect(view.queryByText("No maintenance history")).toBeNull();
  });

  it("renders nothing and calls nothing for a caller who may not read", async () => {
    const view = await renderPlugin({
      ui: <SystemMaintenanceSection {...tabContext} />,
      as: nobody(),
      apis: [empty()],
    });
    await settle();
    expect(view.queryByText("No maintenance history")).toBeNull();
    expect(maintenanceCalls(view.calls)).toBe(0);
  });

  it("is not mounted by the hub for a caller who may not read maintenances", () => {
    const extensions = (maintenancePlugin.extensions ?? []).filter((extension) =>
      ["maintenance.system-tab-section.maintenance", "maintenance.dashboard.upcoming"].includes(
        extension.id,
      ),
    );
    expect(extensions).toHaveLength(2);
    const visible = (persona: Persona) =>
      filterReadableExtensions({ extensions, principal: persona.principal }).length;
    expect(visible(nobody())).toBe(0);
    expect(visible(reader())).toBe(2);
  });
});

describe("Home upcoming maintenances", () => {
  it("says a failed read out loud instead of staying silent", async () => {
    const view = await renderPlugin({
      ui: <DashboardUpcomingMaintenances />,
      as: reader(),
      apis: [failing(), catalog()],
    });
    expect(await view.findByText("Could not load the planned maintenances.")).toBeTruthy();
  });

  it("renders nothing and calls nothing for a caller who may not read", async () => {
    const view = await renderPlugin({
      ui: <DashboardUpcomingMaintenances />,
      as: nobody(),
      apis: [empty(), catalog()],
    });
    await settle();
    expect(view.queryByText("Planned maintenances")).toBeNull();
    expect(maintenanceCalls(view.calls)).toBe(0);
  });
});
