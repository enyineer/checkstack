import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { CatalogApi } from "@checkstack/catalog-common";
import { DashboardsApi } from "@checkstack/dashboards-common";
import { DashboardsListPage } from "./DashboardsListPage";

afterEach(() => cleanup());

describe("DashboardsListPage with no dashboards", () => {
  it("offers New dashboard ONCE", async () => {
    const view = await renderPlugin({
      ui: <DashboardsListPage />,
      as: adminPersona(),
      apis: [
        mockApi(DashboardsApi, {
          listDashboards: async () => ({ dashboards: [] }),
        }),
        mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) }),
      ],
    });
    await view.findByText("No dashboards yet");
    expect(view.getAllByRole("button", { name: /New dashboard/ })).toHaveLength(
      1,
    );
    expectNoDuplicateActions(view.container);
  });
});
