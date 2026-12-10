import { describe, expect, it } from "bun:test";
import type { HookUnsubscribe } from "@checkstack/backend-api";
import {
  isAccessRuleOwnedBy,
  metadataPluginIdsForPackages,
  resolveMetadataPluginId,
  selectPluginAccessRules,
  teardownPluginInProcess,
  uninstallDataTargets,
  type PluginTeardownState,
} from "./plugin-teardown";

describe("resolveMetadataPluginId", () => {
  it("prefers the id recorded on the shared plugins row", () => {
    expect(
      resolveMetadataPluginId({ recordedId: "widget", loadedId: "stale" }),
    ).toBe("widget");
  });

  it("falls back to what this pod loaded", () => {
    expect(
      resolveMetadataPluginId({ recordedId: null, loadedId: "widget" }),
    ).toBe("widget");
  });

  it("is undefined for a package that registered nothing", () => {
    expect(
      resolveMetadataPluginId({ recordedId: undefined, loadedId: undefined }),
    ).toBeUndefined();
    expect(
      resolveMetadataPluginId({ recordedId: "", loadedId: undefined }),
    ).toBeUndefined();
  });
});

describe("metadataPluginIdsForPackages", () => {
  it("single-package plugin: one row, one id", () => {
    expect(
      metadataPluginIdsForPackages({
        rows: [
          { name: "@acme/widget", type: "plugin", metadataPluginId: "widget" },
        ],
      }),
    ).toEqual({ pluginIds: ["widget"], unresolved: [] });
  });

  it("three-package bundle: only the backend package carries an id", () => {
    expect(
      metadataPluginIdsForPackages({
        rows: [
          {
            name: "@acme/widget-common",
            type: "common",
            metadataPluginId: null,
          },
          {
            name: "@acme/widget-backend",
            type: "backend",
            metadataPluginId: "widget",
          },
          {
            name: "@acme/widget-frontend",
            type: "frontend",
            metadataPluginId: null,
          },
        ],
      }),
    ).toEqual({ pluginIds: ["widget"], unresolved: [] });
  });

  it("backend-only package: one row, one id", () => {
    expect(
      metadataPluginIdsForPackages({
        rows: [
          {
            name: "@acme/widget-backend",
            type: "backend",
            metadataPluginId: "widget",
          },
        ],
      }),
    ).toEqual({ pluginIds: ["widget"], unresolved: [] });
  });

  it("reports a backend package that never loaded instead of guessing an id", () => {
    expect(
      metadataPluginIdsForPackages({
        rows: [
          {
            name: "@acme/widget-backend",
            type: "backend",
            metadataPluginId: null,
          },
        ],
      }),
    ).toEqual({ pluginIds: [], unresolved: ["@acme/widget-backend"] });
  });

  it("does not repeat an id shared by several rows", () => {
    expect(
      metadataPluginIdsForPackages({
        rows: [
          { name: "a", type: "backend", metadataPluginId: "widget" },
          { name: "b", type: "plugin", metadataPluginId: "widget" },
        ],
      }).pluginIds,
    ).toEqual(["widget"]);
  });
});

describe("uninstallDataTargets", () => {
  it("names the one schema of a three-package bundle, by metadata id", () => {
    expect(
      uninstallDataTargets({
        rows: [
          { name: "@acme/widget-common", type: "common", metadataPluginId: null },
          { name: "@acme/widget-backend", type: "backend", metadataPluginId: "widget" },
          { name: "@acme/widget-frontend", type: "frontend", metadataPluginId: null },
        ],
      }),
    ).toEqual({ pluginIds: ["widget"], schemasToDrop: ["plugin_widget"] });
  });

  it("names the schema of a single-package plugin", () => {
    expect(
      uninstallDataTargets({
        rows: [{ name: "@acme/widget", type: "plugin", metadataPluginId: "widget" }],
      }),
    ).toEqual({ pluginIds: ["widget"], schemasToDrop: ["plugin_widget"] });
  });

  it("names nothing for a package that never loaded", () => {
    expect(
      uninstallDataTargets({
        rows: [{ name: "@acme/widget", type: "plugin", metadataPluginId: null }],
      }),
    ).toEqual({ pluginIds: [], schemasToDrop: [] });
  });
});

describe("access rule ownership", () => {
  it("matches the `<id>.` prefix, not a longer id or the package name", () => {
    expect(
      isAccessRuleOwnedBy({ accessRuleId: "widget.a.read", pluginId: "widget" }),
    ).toBe(true);
    expect(
      isAccessRuleOwnedBy({ accessRuleId: "widgets.a.read", pluginId: "widget" }),
    ).toBe(false);
    expect(
      isAccessRuleOwnedBy({
        accessRuleId: "widget.a.read",
        pluginId: "@acme/widget-backend",
      }),
    ).toBe(false);
    expect(
      selectPluginAccessRules({
        accessRules: [{ id: "widget.a" }, { id: "catalog.a" }],
        pluginId: "widget",
      }),
    ).toEqual([{ id: "widget.a" }]);
  });
});

function createState({ calls }: { calls: string[] }): PluginTeardownState {
  const unsubscribe: HookUnsubscribe = async () => {
    calls.push("unsubscribe");
  };
  return {
    cleanupHandlers: new Map([
      [
        "widget",
        [
          async () => {
            calls.push("cleanup-1");
          },
          async () => {
            calls.push("cleanup-2");
            throw new Error("boom");
          },
        ],
      ],
    ]),
    shutdownHooks: new Map([["widget", [{}]]]),
    hookSubscriptions: new Map([["widget", [unsubscribe]]]),
    pluginHttpHandlers: new Map([["widget", {}]]),
    pluginMetadataRegistry: new Map<string, unknown>([
      ["widget", {}],
      ["catalog", {}],
    ]),
    pluginJobs: new Map([
      [
        "widget",
        {
          deactivate: async () => {
            calls.push("jobs");
          },
        },
      ],
    ]),
    removeRouters: ({ pluginId }) => calls.push(`routers:${pluginId}`),
    removeCollectors: ({ pluginId, remainingPluginIds }) =>
      calls.push(
        `collectors:${pluginId}:${[...remainingPluginIds].join(",")}`,
      ),
    removeAccessRules: ({ pluginId }) => calls.push(`access:${pluginId}`),
    removeExtensionPoints: ({ pluginId }) =>
      calls.push(`extension-points:${pluginId}`),
    logger: { error: () => {} },
  };
}

describe("teardownPluginInProcess", () => {
  it("removes every registry entry of the plugin and nothing else", async () => {
    const calls: string[] = [];
    const state = createState({ calls });

    await teardownPluginInProcess({ pluginId: "widget", state });

    expect(calls).toEqual([
      "cleanup-2",
      "cleanup-1",
      "unsubscribe",
      "jobs",
      "routers:widget",
      "extension-points:widget",
      "collectors:widget:catalog",
      "access:widget",
    ]);
    expect(state.cleanupHandlers.has("widget")).toBe(false);
    expect(state.shutdownHooks.has("widget")).toBe(false);
    expect(state.hookSubscriptions.has("widget")).toBe(false);
    expect(state.pluginHttpHandlers.has("widget")).toBe(false);
    expect(state.pluginMetadataRegistry.has("widget")).toBe(false);
    expect(state.pluginMetadataRegistry.has("catalog")).toBe(true);
    expect(state.pluginJobs.has("widget")).toBe(false);
  });

  it("keeps going when a cleanup, unsubscribe or job stop fails", async () => {
    const calls: string[] = [];
    const state = createState({ calls });
    state.hookSubscriptions.set("widget", [
      async () => {
        throw new Error("unsubscribe failed");
      },
    ]);
    state.pluginJobs.set("widget", {
      deactivate: async () => {
        throw new Error("jobs failed");
      },
    });

    await teardownPluginInProcess({ pluginId: "widget", state });

    expect(calls).toContain("access:widget");
    expect(state.pluginJobs.has("widget")).toBe(false);
  });
});
