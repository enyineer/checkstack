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
import { MaintenanceApi } from "../api";
import { MaintenancesPage } from "./MaintenancesPage";

afterEach(() => cleanup());

describe("MaintenancesPage with no maintenance", () => {
  it("offers Schedule maintenance ONCE: the empty state carries it, the header does not repeat it", async () => {
    const view = await renderPlugin({
      ui: <MaintenancesPage />,
      as: adminPersona(),
      apis: [
        mockApi(MaintenanceApi, {
          listMaintenances: async () => ({
            items: [],
            total: 0,
            limit: 100,
            offset: 0,
          }),
        }),
        mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) }),
      ],
    });
    await view.findByText("No planned maintenance");
    expect(
      view.getAllByRole("button", { name: /Schedule maintenance/ }),
    ).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });
});
