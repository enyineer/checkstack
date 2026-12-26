import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { AutomationApi } from "@checkstack/automation-common";
import { AutomationsPage } from "./AutomationsIndexPage";

afterEach(() => cleanup());

describe("Automations page with no automations", () => {
  it("offers the way to start ONCE: the empty state carries it, the header does not repeat it", async () => {
    const view = await renderPlugin({
      ui: <AutomationsPage />,
      as: adminPersona(),
      apis: [
        mockApi(AutomationApi, {
          listAutomations: async () => ({
            items: [],
            total: 0,
            limit: 100,
            offset: 0,
          }),
          listAutomationGroups: async () => ({ groups: [] }),
        }),
      ],
    });
    await view.findByText("Automate your first response");
    expect(view.queryByRole("link", { name: /New automation/ })).toBeNull();
    expect(
      view.getAllByRole("link", { name: /Start from a template/ }),
    ).toHaveLength(1);
    expectNoDuplicateActions(view.container);
    // Nothing to narrow yet, so no search and no filters either.
    expect(view.container.querySelector("input")).toBeNull();
  });
});
