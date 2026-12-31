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
  type InstallPreview,
} from "@checkstack/pluginmanager-common";
import { InstallPluginPage } from "./InstallPluginPage";

/**
 * Whoever installs a plugin knows beforehand what it brings, what it may access
 * and whether a restart is needed. An install that must fail is never offered.
 */

afterEach(() => cleanup());

const PACKAGE = "@acme/feeds-backend";

const primary: InstallPreview["primary"] = {
  name: PACKAGE,
  version: "1.1.0",
  description: "Checks RSS feeds.",
  author: "Acme",
  license: "MIT",
  checkstack: { type: "backend", pluginId: "acme-feeds" },
};

const preview = (over: Partial<InstallPreview> = {}): InstallPreview => ({
  titles: { [PACKAGE]: "Feeds" },
  change: "install",
  primary,
  packages: [primary],
  compatibilityIssues: [],
  totalSizeBytes: 2048,
  hasInstallScripts: false,
  ...over,
});

const NPM_SOURCE = {
  id: "npm",
  label: "npm registry",
  input: "form" as const,
  fields: {
    type: "object",
    properties: { packageName: { type: "string", title: "Package name" } },
  },
};

async function open(answer: InstallPreview, install?: () => Promise<never>) {
  const view = await renderPlugin({
    ui: <InstallPluginPage />,
    as: adminPersona(),
    apis: [
      mockApi(PluginManagerApi, {
        listInstallSources: async () => ({ sources: [NPM_SOURCE] }),
        previewInstall: async () => answer,
        ...(install ? { install } : {}),
      }),
    ],
  });
  fireEvent.change(await view.findByLabelText("Package name"), {
    target: { value: PACKAGE },
  });
  fireEvent.click(view.getByRole("button", { name: "Preview install" }));
  return view;
}

describe("InstallPluginPage", () => {
  it("says what the plugin brings, may access and needs, under its own name", async () => {
    const view = await open(preview({ hasInstallScripts: true }));
    const dialog = await view.findByRole("dialog", { name: "Install Feeds?" });
    for (const text of [
      "No restart is needed.",
      "It can read and change all data in Checkstack, including secrets.",
      "A part that runs on your servers",
      "runs programs of its own on your servers",
      "Acme",
      "MIT",
      "2 KB",
    ]) {
      expect(dialog.textContent).toContain(text);
    }
    // The package name is a detail, not the name of the plugin.
    expect(dialog.textContent).not.toContain(PACKAGE);
  });

  it("offers no install that would fail, and says why in words", async () => {
    const view = await open(
      preview({
        titles: { [PACKAGE]: "Feeds", "@acme/old-feeds": "Old feeds" },
        compatibilityIssues: [
          {
            pluginName: PACKAGE,
            kind: "plugin-id-taken",
            code: "CSP106",
            dependency: PACKAGE,
            declared: PACKAGE,
            actual: "@acme/old-feeds",
            message: `Plugin package '${PACKAGE}' uses the plugin id 'acme-feeds'.`,
          },
        ],
      }),
    );
    expect(await view.findByText("Feeds cannot be installed")).toBeTruthy();
    expect(view.getByText(/already used by Old feeds/)).toBeTruthy();
    expect(view.queryByRole("dialog")).toBeNull();
    expect(view.queryByRole("button", { name: "Install plugin" })).toBeNull();
    expect(view.container.textContent).not.toContain(PACKAGE);
    fireEvent.click(view.getByRole("button", { name: "Details" }));
    expect(view.container.textContent).toContain(`'${PACKAGE}' uses the plugin id`);
  });

  it("keeps a failed install on the page, in words", async () => {
    const view = await open(preview(), async () => {
      throw new Error(`Plugin '${PACKAGE}' did not start: boom [CSP109]`);
    });
    const dialog = await view.findByRole("dialog", { name: "Install Feeds?" });
    const field = dialog.querySelector("input");
    if (!field) throw new Error("no field for the name");
    fireEvent.input(field, { target: { value: "Feeds" } });
    // The field has the focus, where React in the test DOM reads the value on key up.
    fireEvent.keyUp(field);
    const button = view.getByRole("button", { name: "Install plugin" });
    await waitFor(() => expect(button.hasAttribute("disabled")).toBe(false));
    fireEvent.click(button);
    expect(await view.findByText("Feeds could not be installed")).toBeTruthy();
    expect(view.queryByText(/boom/)).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Details" }));
    expect(view.getByText(/boom/)).toBeTruthy();
  });
});
