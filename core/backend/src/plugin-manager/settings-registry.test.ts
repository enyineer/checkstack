import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { defineSettings } from "@checkstack/common";
import {
  clearPluginSettings,
  listRegisteredSettings,
  markPluginRouted,
  registerPluginSettings,
  settingsRouterFor,
} from "./settings-registry";
import type { ServiceRegistry } from "../services/service-registry";

const store = defineSettings({
  id: "guard-settings",
  version: 1,
  schema: z.object({ enabled: z.boolean() }),
  default: { enabled: false },
});

const registry = {} as ServiceRegistry;

describe("settings registry", () => {
  it("lists registered settings by plugin", () => {
    registerPluginSettings({
      pluginId: "guard-a",
      registry,
      definition: store,
    });
    expect(
      listRegisteredSettings().some(
        (entry) =>
          entry.pluginId === "guard-a" && entry.definition.id === "guard-settings",
      ),
    ).toBe(true);
    expect(Object.keys(settingsRouterFor({ pluginId: "guard-a" }))).toHaveLength(0);
    clearPluginSettings({ pluginId: "guard-a" });
  });

  it("throws, naming the plugin, when the same settings id is registered twice", () => {
    registerPluginSettings({ pluginId: "guard-c", registry, definition: store });
    expect(() =>
      registerPluginSettings({ pluginId: "guard-c", registry, definition: store }),
    ).toThrow(/guard-settings.*guard-c.*twice/);
    clearPluginSettings({ pluginId: "guard-c" });
  });

  it("throws, naming the plugin, when settings are registered after the router", () => {
    markPluginRouted({ pluginId: "guard-b" });
    expect(() =>
      registerPluginSettings({
        pluginId: "guard-b",
        registry,
        definition: store,
      }),
    ).toThrow("Plugin 'guard-b' called env.registerSettings('guard-settings') after registering its router");
    clearPluginSettings({ pluginId: "guard-b" });
    expect(() =>
      registerPluginSettings({ pluginId: "guard-b", registry, definition: store }),
    ).not.toThrow();
    clearPluginSettings({ pluginId: "guard-b" });
  });
});
