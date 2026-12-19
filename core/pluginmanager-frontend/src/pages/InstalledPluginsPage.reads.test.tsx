import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  expectNoDuplicateActions,
  mockApi,
  provideApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { createApiRef } from "@checkstack/frontend-api";
import { PluginManagerApi } from "@checkstack/pluginmanager-common";
import { InstalledPluginsPage } from "./InstalledPluginsPage";

/**
 * No false all-clear: a failed plugin list is an error, never "No plugins
 * discovered yet", and a caller who may not view plugins gets no list call.
 */

afterEach(() => cleanup());

// The install tip reads the session through the auth API (by ref id, so this
// package needs no dependency on auth-frontend). No session: no tip read.
const signedOutSession = provideApi(
  createApiRef<{ useSession: () => { data: null; isPending: boolean } }>(
    "auth.api",
  ),
  { useSession: () => ({ data: null, isPending: false }) },
);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

const backendDown = async (): Promise<never> => {
  throw new Error("backend down");
};

const EMPTY_TEXT = "No plugins discovered yet";

describe("InstalledPluginsPage reads", () => {
  it("shows a failed list as an error, never the empty state", async () => {
    const view = await renderPlugin({
      ui: <InstalledPluginsPage />,
      overrides: [signedOutSession],
      apis: [mockApi(PluginManagerApi, { list: backendDown })],
    });
    expect(await view.findByText("Could not load plugins")).toBeTruthy();
    expect(view.queryByText(EMPTY_TEXT)).toBeNull();
  });

  it("shows the empty state for a ready empty list", async () => {
    const view = await renderPlugin({
      ui: <InstalledPluginsPage />,
      overrides: [signedOutSession],
      apis: [mockApi(PluginManagerApi, { list: async () => ({ plugins: [] }) })],
    });
    expect(await view.findByText(EMPTY_TEXT)).toBeTruthy();
  });

  it("offers Install plugin once (the empty state owns it, the header does not repeat it)", async () => {
    const view = await renderPlugin({
      ui: <InstalledPluginsPage />,
      overrides: [signedOutSession],
      as: adminPersona(),
      apis: [mockApi(PluginManagerApi, { list: async () => ({ plugins: [] }) })],
    });
    await view.findByText(EMPTY_TEXT);
    expect(view.getAllByRole("link", { name: /Install plugin/ })).toHaveLength(1);
    expect(view.getByRole("link", { name: /Events/ })).toBeTruthy();
    expectNoDuplicateActions(view.container);
  });

  it("never lists or calls for a caller without the read rule", async () => {
    const view = await renderPlugin({
      ui: <InstalledPluginsPage />,
      overrides: [signedOutSession],
      as: userPersona({ rules: [] }),
      apis: [mockApi(PluginManagerApi, { list: async () => ({ plugins: [] }) })],
    });
    await settle();
    expect(view.queryByText(EMPTY_TEXT)).toBeNull();
    expect(
      view.calls.filter(
        (call) =>
          call.pluginId === PluginManagerApi.pluginId && call.procedure === "list",
      ),
    ).toEqual([]);
  });
});
