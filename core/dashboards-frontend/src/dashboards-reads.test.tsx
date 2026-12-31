import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { filterReadableExtensions } from "@checkstack/frontend-api";
import {
  CatalogApi,
  catalogAccess,
  type System,
} from "@checkstack/catalog-common";
import { DashboardsApi, dashboardsAccess } from "@checkstack/dashboards-common";
import dashboardsPlugin from "./index";
import { SystemDashboardsCard } from "./components/SystemDashboardsCard";
import { DashboardsListPage } from "./pages/DashboardsListPage";

afterEach(() => cleanup());

const system: System = {
  id: "9645b47a-9dce-47d3-9313-4c36e7913509",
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

const READ = dashboardsAccess.dashboard.read.qualifiedId;
// System-hub reads are delegated to the system (`instanceAccess: parent`):
// the backend also needs read on the system, so the reader holds both.
const SYSTEM_READ = catalogAccess.system.read.qualifiedId;
const reader = () => userPersona({ rules: [READ, SYSTEM_READ] });
const nobody = () => userPersona({ rules: [] });

const failing = () =>
  mockApi(DashboardsApi, {
    listDashboardsForSystem: async () => {
      throw new Error("backend down");
    },
    listDashboards: async () => {
      throw new Error("backend down");
    },
    getHomePins: async () => ({ source: "none", dashboards: [], globalDashboards: [] }),
  });

const empty = () =>
  mockApi(DashboardsApi, {
    listDashboardsForSystem: async () => ({ dashboards: [] }),
    listDashboards: async () => ({ dashboards: [] }),
    getHomePins: async () => ({ source: "none", dashboards: [], globalDashboards: [] }),
  });

const catalog = () =>
  mockApi(CatalogApi, { listSystems: async () => ({ systems: [system] }) });

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const dashboardsCalls = (calls: { pluginId: string }[]) =>
  calls.filter((call) => call.pluginId === DashboardsApi.pluginId).length;

describe("System hub Dashboards card", () => {
  it("shows a failed read as an error, never as 'No dashboards yet'", async () => {
    const view = await renderPlugin({
      ui: <SystemDashboardsCard {...tabContext} />,
      as: reader(),
      apis: [failing()],
    });
    expect(await view.findByText("Could not load the dashboards.")).toBeTruthy();
    expect(view.queryByText(/No dashboards yet/)).toBeNull();
  });

  it("renders nothing and calls nothing for a caller who may not list them", async () => {
    for (const as of [nobody(), guestPersona()]) {
      const view = await renderPlugin({
        ui: <SystemDashboardsCard {...tabContext} />,
        as,
        apis: [empty()],
      });
      await settle();
      expect(view.container.textContent).toBe("");
      expect(dashboardsCalls(view.calls)).toBe(0);
      cleanup();
    }
  });

  it("drops the Dashboards tab and the Home pins for a guest", () => {
    const ids = ["dashboards.system-tab.dashboards", "dashboards.pinned-dashboards"];
    const contributions = (dashboardsPlugin.extensions ?? []).filter((extension) =>
      ids.includes(extension.id),
    );
    expect(contributions.map((extension) => extension.id).toSorted()).toEqual(
      ids.toSorted(),
    );
    expect(
      filterReadableExtensions({
        extensions: contributions,
        principal: guestPersona().principal,
      }),
    ).toEqual([]);
  });
});

describe("Dashboards list page", () => {
  it("shows a failed read as an error, never as 'No dashboards yet'", async () => {
    const view = await renderPlugin({
      ui: <DashboardsListPage />,
      as: reader(),
      apis: [failing(), catalog()],
    });
    expect(await view.findByText("Could not load the dashboards.")).toBeTruthy();
    expect(view.queryByText("No dashboards yet")).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <DashboardsListPage />,
      as: reader(),
      apis: [empty(), catalog()],
    });
    expect(await view.findByText("No dashboards yet")).toBeTruthy();
  });
});
