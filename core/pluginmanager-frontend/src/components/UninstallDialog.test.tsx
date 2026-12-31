import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import {
  PluginManagerApi,
  type UninstallPreview,
} from "@checkstack/pluginmanager-common";
import { UninstallDialog } from "./UninstallDialog";

/** Nobody uninstalls a plugin without knowing what else stops working. */

afterEach(() => cleanup());

const PACKAGE = "@acme/feeds-backend";

const PREVIEW: UninstallPreview = {
  pluginName: PACKAGE,
  titles: {
    [PACKAGE]: "Feeds",
    "@acme/digest": "Digest",
    "@acme/keeper": "Keeper",
  },
  siblings: [PACKAGE],
  dependents: ["@acme/digest"],
  schemasToDrop: ["plugin_acme-feeds"],
  schemasKept: [{ schema: "plugin_keeper", ownedBy: "@acme/keeper" }],
  pluginConfigCount: 3,
};

async function open(previewUninstall: () => Promise<UninstallPreview>) {
  return renderPlugin({
    ui: <UninstallDialog packageName={PACKAGE} title="Feeds" onClose={() => {}} />,
    as: adminPersona(),
    apis: [
      mockApi(PluginManagerApi, {
        previewUninstall,
        uninstall: async () => ({
          success: true,
          uninstalledPackages: [PACKAGE],
          schemasKept: [],
        }),
      }),
    ],
  });
}

describe("UninstallDialog", () => {
  it("names what stops working and what is kept, without packages or schemas", async () => {
    const view = await open(async () => PREVIEW);
    await view.findByText(/Digest needs Feeds and stops working too/);
    const dialog = view.getByRole("dialog", { name: "Uninstall Feeds?" });
    for (const text of [
      "No restart is needed.",
      "Also uninstall Digest",
      "3 saved entries",
      "Data shared with Keeper is kept in any case.",
    ]) {
      expect(dialog.textContent).toContain(text);
    }
    expect(dialog.textContent).not.toMatch(/@acme|plugin_|schema/);
  });

  it("deletes nothing unless asked to", async () => {
    const view = await open(async () => PREVIEW);
    const button = await view.findByRole("button", { name: "Uninstall plugin" });
    fireEvent.input(view.getByRole("textbox"), { target: { value: "Feeds" } });
    // The field has the focus, where React in the test DOM reads the value on key up.
    fireEvent.keyUp(view.getByRole("textbox"));
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    fireEvent.click(button);
    await waitFor(() => {
      expect(view.calls.find(({ procedure }) => procedure === "uninstall")?.input).toEqual({
        pluginName: PACKAGE,
        deleteSchema: false,
        deleteConfigs: false,
        cascade: false,
        confirm: PACKAGE,
      });
    });
  });

  it("offers no uninstall while its effects are unknown", async () => {
    const view = await open(async () => {
      throw new Error("backend down");
    });
    expect(
      await view.findByText("Could not load what this uninstall affects."),
    ).toBeTruthy();
    expect(view.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(view.queryByRole("button", { name: "Uninstall plugin" })).toBeNull();
  });
});
