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
import { IncidentApi } from "../api";
import { IncidentsPage } from "./IncidentsPage";

afterEach(() => cleanup());

describe("IncidentsPage with no incidents", () => {
  it("offers Report incident ONCE: the empty state carries it, the header does not repeat it", async () => {
    const view = await renderPlugin({
      ui: <IncidentsPage />,
      as: adminPersona(),
      apis: [
        mockApi(IncidentApi, {
          listIncidents: async () => ({
            items: [],
            total: 0,
            limit: 100,
            offset: 0,
          }),
        }),
        mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) }),
      ],
    });
    await view.findByText("No open incidents");
    expect(
      view.getAllByRole("button", { name: /Report incident/ }),
    ).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });
});
