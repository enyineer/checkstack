import { describe, it, expect, beforeEach } from "bun:test";
import {
  pluginRegistry,
  createSlot,
  createSlotExtension,
} from "@checkstack/frontend-api";
import { FrontendPlugin } from "@checkstack/frontend-api";
import { createRoutes, IaNodes, PUBLIC_GATE, testPluginMetadata } from "@checkstack/common";
import React from "react";

// Create test slots
const slotA = createSlot({ plugin: { pluginId: "test" }, id: "slot-a" });
const sharedSlot = createSlot({ plugin: { pluginId: "test" }, id: "shared-slot" });

// Create test routes using the new pattern
const testRoutes = createRoutes({
  plugin: { pluginId: "test" },
  routes: {
    home: { path: "/", ia: { exempt: "public", reason: "test" } },
    config: { path: "/config", ia: { exempt: "public", reason: "test" } },
  },
});

const pluginBRoutes = createRoutes({
  plugin: { pluginId: "plugin-b" },
  routes: {
    home: { path: "/", ia: { exempt: "public", reason: "test" } },
  },
});

describe("PluginRegistry", () => {
  beforeEach(() => {
    // Clear the registry before each test.
    // Since it's a singleton, we need to manually clear its private state if possible,
    // or just accept that it's additive if we don't want to refactor.
    // Let's refactor the registry to be a class we can instantiate for testing.
    // For now, I'll just check if I can clear it.
    pluginRegistry.reset();
  });

  const mockPlugin: FrontendPlugin = {
    metadata: testPluginMetadata({ pluginId: "test" }),
    extensions: [
      createSlotExtension(slotA, {
        id: "extension-1",
        component: () => React.createElement("div", null, "Hello"),
      }),
    ],
    routes: [
      {
        route: testRoutes.routes.home,
        gate: PUBLIC_GATE,
        element: React.createElement("div", null, "Test Route"),
      },
    ],
  };

  it("should register a plugin and its extensions", () => {
    pluginRegistry.register(mockPlugin);

    expect(pluginRegistry.getPlugins()).toContain(mockPlugin);
    const extensions = pluginRegistry.getExtensions(slotA.id);
    expect(extensions).toHaveLength(1);
    expect(extensions[0].id).toBe("extension-1");
  });

  it("should return empty array for unknown slotId", () => {
    const extensions = pluginRegistry.getExtensions("unknown-slot");
    expect(extensions).toEqual([]);
  });

  it("should aggregate all routes from registered plugins", () => {
    const pluginB: FrontendPlugin = {
      metadata: testPluginMetadata({ pluginId: "plugin-b" }),
      routes: [
        {
          route: pluginBRoutes.routes.home,
          gate: PUBLIC_GATE,
          element: React.createElement("div", null, "Plugin B Route"),
        },
      ],
    };

    pluginRegistry.register(mockPlugin);
    pluginRegistry.register(pluginB);

    const routes = pluginRegistry.getAllRoutes();
    expect(routes).toHaveLength(2);
    expect(routes.map((r) => r.path)).toContain("/test");
    expect(routes.map((r) => r.path)).toContain("/plugin-b");
  });

  it("should allow multiple plugins to register extensions for the same slot", () => {
    const pluginA: FrontendPlugin = {
      metadata: testPluginMetadata({ pluginId: "plugin-a" }),
      extensions: [
        createSlotExtension(sharedSlot, {
          id: "ext-a",
          component: () => React.createElement("div", null, "A"),
        }),
      ],
    };

    const pluginB: FrontendPlugin = {
      metadata: testPluginMetadata({ pluginId: "plugin-b" }),
      extensions: [
        createSlotExtension(sharedSlot, {
          id: "ext-b",
          component: () => React.createElement("div", null, "B"),
        }),
      ],
    };

    pluginRegistry.register(pluginA);
    pluginRegistry.register(pluginB);

    const extensions = pluginRegistry.getExtensions(sharedSlot.id);
    expect(extensions).toHaveLength(2);
    expect(extensions.map((e) => e.id)).toContain("ext-a");
    expect(extensions.map((e) => e.id)).toContain("ext-b");
  });

  it("getAllRoutes preserves both eager (element) and lazy (load) routes", () => {
    const loader = () =>
      Promise.resolve({
        default: () => React.createElement("div", null, "Lazy"),
      });
    const plugin: FrontendPlugin = {
      metadata: testPluginMetadata({ pluginId: "test" }),
      routes: [
        { route: testRoutes.routes.home, gate: PUBLIC_GATE, element: React.createElement("div") },
        { route: testRoutes.routes.config, gate: PUBLIC_GATE, load: loader },
      ],
    };
    pluginRegistry.register(plugin);

    const routes = pluginRegistry.getAllRoutes();
    const home = routes.find((r) => r.path === "/test");
    const config = routes.find((r) => r.path === "/test/config");
    expect(home?.element).toBeDefined();
    expect(home?.load).toBeUndefined();
    expect(config?.load).toBe(loader);
    expect(config?.element).toBeUndefined();
  });

  it("getPlugins returns a NEW snapshot reference on every change", () => {
    // Required for useSyncExternalStore / useMemo consumers to recompute when
    // a plugin is added or removed at runtime.
    const before = pluginRegistry.getPlugins();
    pluginRegistry.register(mockPlugin);
    const afterRegister = pluginRegistry.getPlugins();
    expect(afterRegister).not.toBe(before);
    expect(afterRegister).toContain(mockPlugin);

    pluginRegistry.unregister("test");
    const afterUnregister = pluginRegistry.getPlugins();
    expect(afterUnregister).not.toBe(afterRegister);
    expect(afterUnregister).not.toContain(mockPlugin);
  });

  it("notifies subscribers on register and unregister", () => {
    let calls = 0;
    const unsubscribe = pluginRegistry.subscribe(() => {
      calls += 1;
    });
    pluginRegistry.register(mockPlugin);
    pluginRegistry.unregister("test");
    expect(calls).toBe(2);

    unsubscribe();
    pluginRegistry.register(mockPlugin);
    expect(calls).toBe(2); // no longer notified after unsubscribe
  });

  describe("IA routes", () => {
    const mounted = createRoutes({
      plugin: { pluginId: "incident" },
      mount: "/incidents",
      routes: {
        overview: {
          path: "/",
          ia: { parent: IaNodes.incidents, label: "Incidents", icon: "Activity" },
          legacy: ["/incident"],
        },
        detail: {
          path: "/:incidentId",
          ia: { parentRoute: "overview", label: "Incident" },
          legacy: ["/incident/:incidentId"],
        },
      },
    });
    const incidentPlugin: FrontendPlugin = {
      metadata: testPluginMetadata({ pluginId: "incident" }),
      routes: [
        { route: mounted.routes.overview, gate: PUBLIC_GATE, element: null },
        { route: mounted.routes.detail, gate: PUBLIC_GATE, element: null },
      ],
    };

    it("registers the mounted fullPath and resolves route ids to it", () => {
      pluginRegistry.register(incidentPlugin);
      expect(pluginRegistry.getAllRoutes().map((r) => r.path)).toEqual([
        "/incidents",
        "/incidents/:incidentId",
      ]);
      expect(
        pluginRegistry.resolveRoute("incident.detail", { incidentId: "i1" }),
      ).toBe("/incidents/i1");
    });

    it("derives the nav entry from the IA placement", () => {
      pluginRegistry.register(incidentPlugin);
      const [overview, detail] = pluginRegistry.getAllRoutes();
      expect(overview.nav).toMatchObject({
        group: "incidents",
        label: "Incidents",
        order: 0,
      });
      expect(detail.nav).toBeUndefined();
    });

    it("memoizes getAllRoutes, getIaTree and getRedirects per version", () => {
      pluginRegistry.register(incidentPlugin);
      expect(pluginRegistry.getAllRoutes()).toBe(pluginRegistry.getAllRoutes());
      expect(pluginRegistry.getIaTree()).toBe(pluginRegistry.getIaTree());
      const redirects = pluginRegistry.getRedirects();
      expect(redirects).toBe(pluginRegistry.getRedirects());
      expect(redirects.map((r) => r.path)).toEqual([
        "/incident",
        "/incident/:incidentId",
      ]);
      expect(
        pluginRegistry
          .getIaTree()
          .childrenOfNode.get("incidents")
          ?.map((r) => r.id),
      ).toEqual(["incident.overview"]);
    });

    it("throws on a duplicate canonical path and registers nothing of the plugin", () => {
      pluginRegistry.register(incidentPlugin);
      const clash: FrontendPlugin = {
        metadata: testPluginMetadata({ pluginId: "other" }),
        routes: [
          {
            route: {
              id: "other.x",
              pluginId: "other",
              path: "/",
              params: [],
              fullPath: "/incidents/:id",
            },
            gate: PUBLIC_GATE,
            element: null,
          },
        ],
      };
      expect(() => pluginRegistry.register(clash)).toThrow(/duplicate-path/);
      expect(pluginRegistry.hasPlugin("other")).toBe(false);
    });

    it("throws when a legacy path equals a canonical path", () => {
      pluginRegistry.register(incidentPlugin);
      const shadow: FrontendPlugin = {
        metadata: testPluginMetadata({ pluginId: "other" }),
        routes: [
          {
            route: {
              id: "other.x",
              pluginId: "other",
              path: "/",
              params: [],
              fullPath: "/other",
              legacy: ["/incidents"],
            },
            gate: PUBLIC_GATE,
            element: null,
          },
        ],
      };
      expect(() => pluginRegistry.register(shadow)).toThrow(
        /legacy-shadows-canonical/,
      );
    });
  });
});
