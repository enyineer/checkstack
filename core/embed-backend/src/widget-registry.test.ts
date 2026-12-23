import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";

import type { PluginMetadata } from "@checkstack/common";

import {
  defineEmbedWidget,
  type EmbedWidgetRegistration,
} from "@checkstack/embed-backend-api";
import { createWidgetRegistry } from "./widget-registry";

const plugin = { pluginId: "demo", title: "Demo" } as PluginMetadata;

const health = defineEmbedWidget({
  plugin: { pluginId: "demo" },
  id: "health",
  surface: "entity-card",
  label: "Health",
  appliesTo: { entityKinds: ["component"] },
  dataSource: {
    procedure: "demo.getBulkSystemHealthStatus",
    inputMapping: { systemIds: "systemIds" },
  },
  layout: { version: 1, root: { type: "statusDot", tone: "success" } },
  dtoSchema: z.object({ status: z.string() }),
  async resolve() {
    return { status: "healthy" };
  },
});

describe("defineEmbedWidget", () => {
  it("produces a registration whose serializable part is a valid declaration", () => {
    const registration: EmbedWidgetRegistration = health;
    expect(registration.id).toBe("demo.health");
    expect(registration.surface).toBe("entity-card");
  });

  it("rejects a declaration outside the frozen contract at definition time", () => {
    expect(() =>
      defineEmbedWidget({
        plugin: { pluginId: "demo" },
        id: "bad",
        // @ts-expect-error - "sidebar" is not a WidgetSurface.
        surface: "sidebar",
        label: "Bad",
        appliesTo: {},
        dataSource: { procedure: "x.y", inputMapping: {} },
        layout: { version: 1, root: { type: "text", markdown: "hi" } },
        dtoSchema: z.object({}),
        async resolve() {
          return {};
        },
      }),
    ).toThrow();
  });
});

describe("createWidgetRegistry", () => {
  it("qualifies an unqualified id with the plugin id", () => {
    const registry = createWidgetRegistry();
    registry.register({ registration: health, plugin });
    expect(registry.get("demo.health")?.ownerPluginId).toBe("demo");
    expect(registry.list()).toHaveLength(1);
  });

  it("returns undefined for an unknown widget", () => {
    const registry = createWidgetRegistry();
    expect(registry.get("nope.nope")).toBeUndefined();
  });

  it("throws on a duplicate id and keeps the first", () => {
    const registry = createWidgetRegistry();
    registry.register({ registration: health, plugin });
    expect(() => registry.register({ registration: health, plugin })).toThrow(
      /Duplicate/,
    );
    expect(registry.list()).toHaveLength(1);
  });

  it("rejects a widget id in another plugin's namespace", () => {
    const registry = createWidgetRegistry();
    const evil = { pluginId: "evil", title: "Evil" } as PluginMetadata;
    expect(() =>
      registry.register({ registration: health, plugin: evil }),
    ).toThrow(/namespace of plugin 'demo'/);
    expect(registry.list()).toHaveLength(0);
  });

  it("rejects a dataSource procedure of another plugin", () => {
    const registry = createWidgetRegistry();
    const foreign = defineEmbedWidget({
      ...health,
      plugin: { pluginId: "demo" },
      id: "foreign",
      dataSource: { procedure: "other.list", inputMapping: {} },
    });
    expect(() => registry.register({ registration: foreign, plugin })).toThrow(
      /belongs to another plugin/,
    );
  });

  it("accepts a widget without a dataSource", () => {
    const registry = createWidgetRegistry();
    const { dataSource: _ignored, ...rest } = health;
    registry.register({
      registration: defineEmbedWidget({ ...rest, plugin: { pluginId: "demo" }, id: "nods" }),
      plugin,
    });
    expect(registry.get("demo.nods")?.dtoVersion).toBe(1);
  });

  it("drops a plugin's widgets on uninstall and keeps the others", () => {
    const registry = createWidgetRegistry();
    const other = { pluginId: "other", title: "Other" } as PluginMetadata;
    registry.register({ registration: health, plugin });
    registry.register({
      registration: defineEmbedWidget({
        ...health,
        plugin: { pluginId: "other" },
        id: "x",
        dataSource: { procedure: "other.list", inputMapping: {} },
      }),
      plugin: other,
    });
    unregisterAllRegistriesByOwner({ pluginId: "demo" });
    expect(registry.get("demo.health")).toBeUndefined();
    expect(registry.get("other.x")).toBeDefined();
  });
});
