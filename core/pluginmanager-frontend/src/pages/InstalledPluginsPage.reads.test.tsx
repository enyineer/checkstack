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
  createApiRef<{ useSession: () => { data: null; isPending: boolean } }>({ plugin: { pluginId: "auth" }, id: "api" }),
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
    expect(await view.findByText("Could not load the plugins.")).toBeTruthy();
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

  it("lists plugins by product name and keeps package names behind Details", async () => {
    const view = await renderPlugin({
      ui: <InstalledPluginsPage />,
      overrides: [signedOutSession],
      as: adminPersona(),
      apis: [
        mockApi(PluginManagerApi, {
          list: async () => ({
            plugins: [
              ...["backend", "frontend"].map((type) => ({
                name: `@checkstack/ai-${type}`,
                version: "0.0.0",
                type: type as "backend" | "frontend",
                enabled: true,
                isUninstallable: false,
                isPrimary: type === "backend",
                bundleId: null,
                instances: [],
                source: null,
              })),
            ],
          }),
          getPluginTitles: async () => ({ titles: { ai: "AI assistant" } }),
        }),
      ],
    });
    expect((await view.findAllByText("AI assistant")).length).toBeGreaterThan(0);
    // One feature for both packages, drawn once: a table or cards, never both.
    expect(view.getAllByText("AI assistant")).toHaveLength(1);
    expect(view.getAllByText("Built in").length).toBeGreaterThan(0);
    // Guard: outside the closed Details disclosure, no package name, no
    // "monorepo", no "v0.0.0" leaks into the list.
    const walker = document.createTreeWalker(view.container, NodeFilter.SHOW_TEXT);
    const texts: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement?.closest("details")) texts.push(node.textContent ?? "");
    }
    const visible = texts.join(" ");
    expect(visible).not.toContain("@checkstack/");
    expect(visible).not.toContain("monorepo");
  });

  it("shows why an installed plugin does not run, with a link to the rule", async () => {
    const view = await renderPlugin({
      ui: <InstalledPluginsPage />,
      overrides: [signedOutSession],
      as: adminPersona(),
      apis: [
        mockApi(PluginManagerApi, {
          list: async () => ({
            plugins: [
              {
                name: "@acme/feeds",
                version: "1.0.0",
                type: "backend" as const,
                enabled: true,
                isUninstallable: true,
                isPrimary: true,
                bundleId: null,
                source: null,
                instances: [
                  {
                    instanceId: "a",
                    hostname: "pod-a",
                    status: "failed" as const,
                    version: "1.0.0",
                    runningVersion: null,
                    code: "CSP112",
                    error: "It needs 'weather'. [CSP112]",
                    warnings: [],
                  },
                ],
              },
            ],
          }),
          getPluginTitles: async () => ({ titles: {} }),
        }),
      ],
    });
    expect((await view.findAllByText("Not running")).length).toBeGreaterThan(0);
    expect(view.getAllByText("It needs 'weather'. [CSP112]").length).toBeGreaterThan(0);
    expect(
      view.getAllByRole("link", { name: "What CSP112 means" })[0]?.getAttribute("href"),
    ).toBe("/checkstack/developer-guide/reference/boot-rules/#csp112");
  });
});
