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
import { SloApi } from "../api";
import { SlosPage } from "./SlosPage";

afterEach(() => cleanup());

describe("SlosPage with no SLOs", () => {
  it("offers New SLO ONCE", async () => {
    const view = await renderPlugin({
      ui: <SlosPage />,
      as: adminPersona(),
      apis: [
        mockApi(SloApi, { listObjectives: async () => ({ objectives: [] }) }),
        mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) }),
      ],
    });
    await view.findByText("No SLOs yet");
    expect(view.getAllByRole("button", { name: /New SLO/ })).toHaveLength(1);
    expectNoDuplicateActions(view.container);
  });
});
