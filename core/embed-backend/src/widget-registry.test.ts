import { describe, expect, it } from "bun:test";
import { z } from "zod";

import type { PluginMetadata } from "@checkstack/common";

import {
  createWidgetRegistry,
  defineEmbedWidget,
  type EmbedWidgetRegistration,
} from "./widget-registry";

const plugin = { pluginId: "demo", title: "Demo" } as PluginMetadata;

const health = defineEmbedWidget({
  id: "demo.health",
  surface: "entity-card",
  title: "Health",
  appliesTo: { entityKinds: ["component"] },
  dataSource: {
    procedure: "healthcheck.getBulkSystemHealthStatus",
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
        id: "demo.bad",
        // @ts-expect-error - "sidebar" is not a WidgetSurface.
        surface: "sidebar",
        title: "Bad",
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
    registry.register(health, plugin);
    expect(registry.get("demo.health")?.ownerPluginId).toBe("demo");
    expect(registry.list()).toHaveLength(1);
  });

  it("returns undefined for an unknown widget", () => {
    const registry = createWidgetRegistry();
    expect(registry.get("nope.nope")).toBeUndefined();
  });
});
