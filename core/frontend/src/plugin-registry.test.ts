import { describe, it, expect, beforeEach } from "bun:test";
import { createSlot, createSlotExtension } from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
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
    hostPluginRegistry.reset();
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
    hostPluginRegistry.register(mockPlugin);

    expect(hostPluginRegistry.getPlugins()).toContain(mockPlugin);
    const extensions = hostPluginRegistry.getExtensions(slotA.id);
    expect(extensions).toHaveLength(1);
    expect(extensions[0].id).toBe("extension-1");
  });

  it("should return empty array for unknown slotId", () => {
    const extensions = hostPluginRegistry.getExtensions("unknown-slot");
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

    hostPluginRegistry.register(mockPlugin);
    hostPluginRegistry.register(pluginB);

    const routes = hostPluginRegistry.getAllRoutes();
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

    hostPluginRegistry.register(pluginA);
    hostPluginRegistry.register(pluginB);

    const extensions = hostPluginRegistry.getExtensions(sharedSlot.id);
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
    hostPluginRegistry.register(plugin);

    const routes = hostPluginRegistry.getAllRoutes();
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
    const before = hostPluginRegistry.getPlugins();
    hostPluginRegistry.register(mockPlugin);
    const afterRegister = hostPluginRegistry.getPlugins();
    expect(afterRegister).not.toBe(before);
    expect(afterRegister).toContain(mockPlugin);

    hostPluginRegistry.unregister("test");
    const afterUnregister = hostPluginRegistry.getPlugins();
    expect(afterUnregister).not.toBe(afterRegister);
    expect(afterUnregister).not.toContain(mockPlugin);
  });

  it("notifies subscribers on register and unregister", () => {
    let calls = 0;
    const unsubscribe = hostPluginRegistry.subscribe(() => {
      calls += 1;
    });
    hostPluginRegistry.register(mockPlugin);
    hostPluginRegistry.unregister("test");
    expect(calls).toBe(2);

    unsubscribe();
    hostPluginRegistry.register(mockPlugin);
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
      hostPluginRegistry.register(incidentPlugin);
      expect(hostPluginRegistry.getAllRoutes().map((r) => r.path)).toEqual([
        "/incidents",
        "/incidents/:incidentId",
      ]);
      expect(
        hostPluginRegistry.resolveRoute("incident.detail", { incidentId: "i1" }),
      ).toBe("/incidents/i1");
    });

    it("derives the nav entry from the IA placement", () => {
      hostPluginRegistry.register(incidentPlugin);
      const [overview, detail] = hostPluginRegistry.getAllRoutes();
      expect(overview.nav).toMatchObject({
        group: "incidents",
        label: "Incidents",
        order: 0,
      });
      expect(detail.nav).toBeUndefined();
    });

    it("memoizes getAllRoutes, getIaTree and getRedirects per version", () => {
      hostPluginRegistry.register(incidentPlugin);
      expect(hostPluginRegistry.getAllRoutes()).toBe(hostPluginRegistry.getAllRoutes());
      expect(hostPluginRegistry.getIaTree()).toBe(hostPluginRegistry.getIaTree());
      const redirects = hostPluginRegistry.getRedirects();
      expect(redirects).toBe(hostPluginRegistry.getRedirects());
      expect(redirects.map((r) => r.path)).toEqual([
        "/incident",
        "/incident/:incidentId",
      ]);
      expect(
        hostPluginRegistry
          .getIaTree()
          .childrenOfNode.get("incidents")
          ?.map((r) => r.id),
      ).toEqual(["incident.overview"]);
    });

    it("throws on a duplicate canonical path and registers nothing of the plugin", () => {
      hostPluginRegistry.register(incidentPlugin);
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
      expect(() => hostPluginRegistry.register(clash)).toThrow(/duplicate-path/);
      expect(hostPluginRegistry.hasPlugin("other")).toBe(false);
    });

    it("throws when a legacy path equals a canonical path", () => {
      hostPluginRegistry.register(incidentPlugin);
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
      expect(() => hostPluginRegistry.register(shadow)).toThrow(
        /legacy-shadows-canonical/,
      );
    });
  });
});
