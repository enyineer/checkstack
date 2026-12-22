import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { PluginManagerApi } from "@checkstack/pluginmanager-common";
import { DataConflictBanner } from "./DataConflictBanner";

afterEach(() => cleanup());

const conflict = {
  pluginId: "new-widgets",
  title: "Widgets",
  previousPluginId: "old-widgets",
  detectedAt: new Date("2026-12-22T10:00:00Z"),
};

function setup() {
  const chosen: unknown[] = [];
  let open = true;
  return {
    chosen,
    api: mockApi(PluginManagerApi, {
      listDataConflicts: async () => ({ conflicts: open ? [conflict] : [] }),
      resolveDataConflict: async (input) => {
        chosen.push(input);
        open = false;
        return { resolved: true };
      },
    }),
  };
}

describe("DataConflictBanner", () => {
  for (const [button, choice] of [
    ["Use the data from before the rename", "previous"],
    ["Keep the current data", "current"],
  ] as const) {
    it(`"${button}" decides with one click and the banner goes away`, async () => {
      const { api, chosen } = setup();
      const view = await renderPlugin({
        ui: <DataConflictBanner />,
        as: adminPersona(),
        apis: [api],
      });
      expect(await view.findByText("Widgets has two sets of data")).toBeTruthy();
      fireEvent.click(view.getByRole("button", { name: button }));
      await waitFor(() =>
        expect(chosen).toEqual([
          { pluginId: "new-widgets", previousPluginId: "old-widgets", choice },
        ]),
      );
      await waitFor(() =>
        expect(view.queryByText("Widgets has two sets of data")).toBeNull(),
      );
    });
  }

  it("asks nobody who may not decide", async () => {
    const { api } = setup();
    const view = await renderPlugin({
      ui: <DataConflictBanner />,
      as: userPersona({ rules: [] }),
      apis: [api],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.queryByText("Widgets has two sets of data")).toBeNull();
  });
});
