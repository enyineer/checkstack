import { describe, expect, it } from "bun:test";
import { z } from "zod";

import type { PluginMetadata } from "@checkstack/common";

import {
  dedupeEntityLinks,
  entityRefKind,
  listWidgets,
  resolveWidgetData,
  widgetApplies,
} from "./service";
import {
  createWidgetRegistry,
  defineEmbedWidget,
  type EmbedWidgetRegistration,
  type RegisteredWidget,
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
  async resolve({ context }) {
    return { status: `ok:${context.systemIds.join(",")}` };
  },
});

const problems = defineEmbedWidget({
  id: "demo.problems",
  surface: "entity-section",
  title: "Open problems",
  appliesTo: { entityKinds: ["component"] },
  dataSource: { procedure: "problems.listProblems", inputMapping: { systemIds: "systemIds" } },
  layout: { version: 1, root: { type: "list", items: { path: "problems" } } },
  dtoSchema: z.object({ problems: z.array(z.string()) }),
  async resolve() {
    return { problems: [] };
  },
});

const homeWidget = defineEmbedWidget({
  id: "demo.home",
  surface: "home",
  title: "Home thing",
  appliesTo: {},
  dataSource: { procedure: "catalog.listSystems", inputMapping: {} },
  layout: { version: 1, root: { type: "text", markdown: "hi" } },
  dtoSchema: z.object({ ok: z.boolean() }),
  async resolve() {
    return { ok: true };
  },
});

function registryWith(...registrations: EmbedWidgetRegistration[]) {
  const registry = createWidgetRegistry();
  for (const registration of registrations) registry.register(registration, plugin);
  return registry;
}

describe("entityRefKind", () => {
  it("reads the kind from a host ref", () => {
    expect(entityRefKind({ entityRef: "component:default/payments" })).toBe("component");
  });
  it("returns undefined for a malformed ref", () => {
    expect(entityRefKind({ entityRef: "no-colon" })).toBeUndefined();
  });
});

describe("widgetApplies", () => {
  const widget = registryWith(health).get("demo.health") as RegisteredWidget;
  it("matches an entity kind", () => {
    expect(widgetApplies({ widget, entityRef: "component:default/x" })).toBe(true);
  });
  it("rejects a different kind", () => {
    expect(widgetApplies({ widget, entityRef: "system:default/x" })).toBe(false);
  });
  it("applies a widget with no entity kinds to any entity", () => {
    const home = registryWith(homeWidget).get("demo.home") as RegisteredWidget;
    expect(widgetApplies({ widget: home, entityRef: undefined })).toBe(true);
    expect(widgetApplies({ widget: home, entityRef: "component:default/x" })).toBe(true);
  });
});

describe("listWidgets", () => {
  it("returns the surface's widgets as descriptors without dataSource wiring", () => {
    const registry = registryWith(health, problems, homeWidget);
    const widgets = listWidgets({
      registry,
      surface: "entity-card",
      entityRef: "component:default/x",
      environment: "production",
      surfaceEnabled: true,
      disabledWidgetIds: [],
    });
    expect(widgets.map((w) => w.id)).toEqual(["demo.health"]);
    expect("dataSource" in widgets[0]!).toBe(false);
    expect(widgets[0]!.environment).toBe("production");
  });

  it("omits a widget an admin switched off", () => {
    const registry = registryWith(health);
    expect(
      listWidgets({
        registry,
        surface: "entity-card",
        entityRef: "component:default/x",
        environment: "production",
        surfaceEnabled: true,
        disabledWidgetIds: ["demo.health"],
      }),
    ).toEqual([]);
  });

  it("returns nothing when the surface is off", () => {
    const registry = registryWith(health);
    expect(
      listWidgets({
        registry,
        surface: "entity-card",
        entityRef: "component:default/x",
        environment: "production",
        surfaceEnabled: false,
        disabledWidgetIds: [],
      }),
    ).toEqual([]);
  });

  it("lists only the widgets declared for the requested surface", () => {
    const registry = registryWith(health, problems, homeWidget);
    const home = listWidgets({
      registry,
      surface: "home",
      environment: "production",
      surfaceEnabled: true,
      disabledWidgetIds: [],
    });
    expect(home.map((w) => w.id)).toEqual(["demo.home"]);
  });
});

describe("resolveWidgetData", () => {
  const widget = registryWith(health).get("demo.health") as RegisteredWidget;
  const base = {
    widget,
    openUrl: ({ systemIds }: { systemIds: readonly string[] }) => `/systems/${systemIds[0]}`,
  };

  it("allows a global reader to see every bound system", async () => {
    const result = await resolveWidgetData({
      ...base,
      linkedSystemIds: ["sys_1", "sys_2"],
      readableSystemIds: ["sys_1", "sys_2"],
      runResolve: ({ systemIds }) => widget.resolve({ context: { systemIds, rpcClient: undefined as never, environment: "production" } }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.envelope.data).toEqual({ status: "ok:sys_1,sys_2" });
      expect(result.envelope.hiddenCount).toBeUndefined();
      expect(result.envelope.openUrl).toBe("/systems/sys_1");
      expect(typeof result.envelope.freshAt).toBe("string");
    }
  });

  it("surfaces the readable intersection and counts the hidden systems", async () => {
    const result = await resolveWidgetData({
      ...base,
      linkedSystemIds: ["sys_1", "sys_2", "sys_3"],
      readableSystemIds: ["sys_2"],
      runResolve: ({ systemIds }) => widget.resolve({ context: { systemIds, rpcClient: undefined as never, environment: "production" } }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.envelope.data).toEqual({ status: "ok:sys_2" });
      expect(result.envelope.hiddenCount).toBe(2);
    }
  });

  it("denies a viewer who can read none of the bound systems", async () => {
    const result = await resolveWidgetData({
      ...base,
      linkedSystemIds: ["sys_1"],
      readableSystemIds: [],
      runResolve: async () => ({ status: "never" }),
    });
    expect(result).toEqual({ ok: false, reason: "no-readable-system" });
  });

  it("denies a widget bound to no system", async () => {
    const result = await resolveWidgetData({
      ...base,
      linkedSystemIds: [],
      readableSystemIds: ["sys_1"],
      runResolve: async () => ({ status: "never" }),
    });
    expect(result).toEqual({ ok: false, reason: "not-linked" });
  });

  it("fails closed when a resolver returns a payload outside its DTO allow-list", async () => {
    await expect(
      resolveWidgetData({
        ...base,
        linkedSystemIds: ["sys_1"],
        readableSystemIds: ["sys_1"],
        runResolve: async () => ({ status: 42 }),
      }),
    ).rejects.toThrow(/DTO allow-list/);
  });
});

describe("dedupeEntityLinks", () => {
  it("keeps the first link per (entityRef, systemId)", () => {
    const links = dedupeEntityLinks({
      links: [
        { entityRef: "component:default/x", systemId: "sys_1", systemName: "A", provenance: "annotation", verified: true, environment: "production" },
        { entityRef: "component:default/x", systemId: "sys_1", systemName: "A2", provenance: "suggestion", verified: false, environment: "production" },
        { entityRef: "component:default/x", systemId: "sys_2", systemName: "B", provenance: "suggestion", verified: false, environment: "production" },
      ],
    });
    expect(links).toHaveLength(2);
    expect(links[0]!.provenance).toBe("annotation");
  });
});
