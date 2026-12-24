import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  fireEvent,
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

describe("MaintenancesPage on a phone", () => {
  // A list mounts only the layout that fits, so the screen has to be a phone.
  const desktopWidth = window.innerWidth;
  beforeEach(() => {
    window.innerWidth = 390;
  });
  afterEach(() => {
    window.innerWidth = desktopWidth;
  });

  it("spells the main action out and keeps Delete in the menu, last", async () => {
    const now = new Date();
    const view = await renderPlugin({
      ui: <MaintenancesPage />,
      as: adminPersona(),
      apis: [
        mockApi(MaintenanceApi, {
          listMaintenances: async () => ({
            items: [
              {
                id: "i1",
                number: 7,
                title: "Checkout is slow",
                suppressNotifications: false,
                createdAt: now,
                updatedAt: now,
                systemIds: ["s1"],
                reference: "MNT-7",
                status: "in_progress",
                startAt: new Date(now.getTime() - 60_000),
                endAt: new Date(now.getTime() + 3_600_000),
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
    const button = await view.findByRole("button", { name: "Complete Checkout is slow" });
    // Cards spell the action out; only the table shows it as an icon.
    expect(button.textContent).toBe("Complete");
    expect(view.container.querySelector("table")).toBeNull();
    const actions = button.parentElement;
    expect(actions?.textContent).not.toContain("Delete");
    expect(actions?.querySelector('[aria-label^="Delete"]')).toBeNull();
    const menu = view.getByRole("button", { name: "More actions for Checkout is slow" });
    // Several at once works without the table header too.
    fireEvent.click(view.getByRole("checkbox", { name: /Select all/ }));
    expect(await view.findByText("1 selected")).toBeTruthy();
    fireEvent.click(menu);
    const items = (await view.findAllByRole("menuitem")).map((item) => item.textContent);
    expect(items).toEqual(["Edit", "Delete"]);
  });
});
