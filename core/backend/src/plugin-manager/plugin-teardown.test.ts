import { describe, expect, it } from "bun:test";
import type { HookUnsubscribe } from "@checkstack/backend-api";
import {
  isAccessRuleOwnedBy,
  metadataPluginIdsForPackages,
  selectPluginAccessRules,
  teardownPluginInProcess,
  uninstallDataTargets,
  type PluginTeardownState,
} from "./plugin-teardown";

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
        remaining: [],
      }),
    ).toEqual({
      pluginIds: ["widget"],
      schemasToDrop: ["plugin_widget"],
      schemasKept: [],
      configOwners: ["widget"],
      unresolved: [],
    });
  });

  it("names the schema of a single-package plugin", () => {
    expect(
      uninstallDataTargets({
        rows: [{ name: "@acme/widget", type: "plugin", metadataPluginId: "widget" }],
        remaining: [],
      }),
    ).toMatchObject({ pluginIds: ["widget"], schemasToDrop: ["plugin_widget"] });
  });

  it("names nothing for a package that never loaded", () => {
    expect(
      uninstallDataTargets({
        rows: [{ name: "@acme/widget", type: "plugin", metadataPluginId: null }],
        remaining: [],
      }),
    ).toEqual({
      pluginIds: [],
      schemasToDrop: [],
      schemasKept: [],
      configOwners: [],
      unresolved: ["@acme/widget"],
    });
  });

  it("never names the schema of a built-in plugin, whatever took its id", () => {
    expect(
      uninstallDataTargets({
        rows: [
          { name: "@acme/healthcheck", type: "plugin", metadataPluginId: "healthcheck" },
        ],
        remaining: [],
      }),
    ).toMatchObject({
      pluginIds: [],
      schemasToDrop: [],
      schemasKept: [{ schema: "plugin_healthcheck", ownedBy: undefined }],
    });
  });

  it("leaves a schema another installed package uses", () => {
    expect(
      uninstallDataTargets({
        rows: [{ name: "@acme/widget", type: "plugin", metadataPluginId: "widget" }],
        remaining: [
          { name: "@other/widget", type: "plugin", metadataPluginId: "widget" },
        ],
      }),
    ).toMatchObject({
      pluginIds: [],
      schemasToDrop: [],
      schemasKept: [{ schema: "plugin_widget", ownedBy: "@other/widget" }],
    });
  });

  it("drops the schema and the configs that were moved aside for a built-in plugin", () => {
    expect(
      uninstallDataTargets({
        rows: [
          {
            name: "@acme/nats",
            type: "plugin",
            metadataPluginId: "healthcheck",
            dataSchema: "plugin_healthcheck__acme_nats",
          },
        ],
        remaining: [],
      }),
    ).toMatchObject({
      pluginIds: [],
      schemasToDrop: ["plugin_healthcheck__acme_nats"],
      configOwners: ["plugin_healthcheck__acme_nats"],
    });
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
          {
            name: "cleanup-1",
            run: async () => {
              calls.push("cleanup-1");
            },
          },
          {
            name: "cleanup-2",
            run: async () => {
              calls.push("cleanup-2");
              throw new Error("boom");
            },
          },
        ],
      ],
    ]),
    shutdownHooks: new Map([["widget", [{}]]]),
    hookSubscriptions: new Map([["widget", [unsubscribe]]]),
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
    removeAccessRules: ({ pluginId }) => calls.push(`access:${pluginId}`),
    removeExtensionPoints: ({ pluginId }) =>
      calls.push(`extension-points:${pluginId}`),
    removeHttpHandlers: ({ pluginId }) => calls.push(`http:${pluginId}`),
    removeServices: ({ pluginId }) => calls.push(`services:${pluginId}`),
    logger: { error: () => {} },
  };
}

describe("teardownPluginInProcess", () => {
  it("removes every registry entry of the plugin and nothing else", async () => {
    const calls: string[] = [];
    const state = createState({ calls });

    await teardownPluginInProcess({
      pluginId: "widget",
      reason: "uninstall",
      state,
    });

    expect(calls).toEqual([
      "cleanup-2",
      "cleanup-1",
      "unsubscribe",
      "jobs",
      "routers:widget",
      "http:widget",
      "extension-points:widget",
      "services:widget",
      "access:widget",
    ]);
    expect(state.cleanupHandlers.has("widget")).toBe(false);
    expect(state.shutdownHooks.has("widget")).toBe(false);
    expect(state.hookSubscriptions.has("widget")).toBe(false);
    expect(state.pluginMetadataRegistry.has("widget")).toBe(false);
    expect(state.pluginMetadataRegistry.has("catalog")).toBe(true);
    expect(state.pluginJobs.has("widget")).toBe(false);
  });

  it("tells cleanups and jobs that another version takes over", async () => {
    const reasons: unknown[] = [];
    const state = createState({ calls: [] });
    state.cleanupHandlers.set("widget", [
      { name: "a", run: ({ reason }) => void reasons.push(reason) },
    ]);
    state.pluginJobs.set("widget", {
      deactivate: async (args) => void reasons.push(args?.reason),
    });
    const given: unknown[] = [];
    const unsubscribe: HookUnsubscribe = async (args) => void given.push(args);
    for (const reason of ["upgrade", "uninstall"] as const) {
      state.hookSubscriptions.set("widget", [unsubscribe]);
      await teardownPluginInProcess({ pluginId: "widget", reason, state });
    }
    expect(reasons).toEqual(["upgrade", "upgrade"]);
    // Only an uninstall gives up the events that wait for the plugin.
    expect(given).toEqual([{ deleteGroup: false }, { deleteGroup: true }]);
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

    await teardownPluginInProcess({
      pluginId: "widget",
      reason: "uninstall",
      state,
    });

    expect(calls).toContain("access:widget");
    expect(state.pluginJobs.has("widget")).toBe(false);
  });
});
