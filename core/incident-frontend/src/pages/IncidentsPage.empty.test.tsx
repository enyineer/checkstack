import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  fireEvent,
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

describe("IncidentsPage on a phone", () => {
  it("spells the main action out and keeps Delete in the menu, last", async () => {
    const now = new Date();
    const view = await renderPlugin({
      ui: <IncidentsPage />,
      as: adminPersona(),
      apis: [
        mockApi(IncidentApi, {
          listIncidents: async () => ({
            items: [
              {
                id: "i1",
                number: 7,
                title: "Checkout is slow",
                suppressNotifications: false,
                createdAt: now,
                updatedAt: now,
                systemIds: ["s1"],
                reference: "INC-7",
                status: "investigating",
                severity: "major",
                healthOverride: null,
              },
            ],
            total: 1,
            limit: 100,
            offset: 0,
          }),
        }),
        mockApi(CatalogApi, { listSystems: async () => ({ systems: [] }) }),
      ],
    });
    const buttons = await view.findAllByRole("button", { name: "Resolve Checkout is slow" });
    // The card shows the word; the table row beside it (desktop) shows an icon.
    const button = buttons.find((candidate) => candidate.textContent === "Resolve");
    expect(button).toBeDefined();
    const actions = button?.parentElement;
    expect(actions?.textContent).not.toContain("Delete");
    expect(actions?.querySelector('[aria-label^="Delete"]')).toBeNull();
    const menu = view.getByRole("button", { name: "More actions for Checkout is slow" });
    fireEvent.click(menu);
    const items = (await view.findAllByRole("menuitem")).map((item) => item.textContent);
    expect(items).toEqual(["Edit", "Delete"]);
  });
});
