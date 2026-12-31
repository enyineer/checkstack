import { describe, expect, it } from "bun:test";
import { z } from "zod";

import type { PluginMetadata } from "@checkstack/common";

import {
  buildWidgetContext,
  dedupeEntityLinks,
  entityRefKind,
  listWidgets,
  resolveInstanceWidgetData,
  resolveViewerWidgetData,
  resolveWidgetData,
  widgetApplies,
} from "./service";
import {
  defineEmbedWidget,
  type EmbedWidgetRegistration,
} from "@checkstack/embed-backend-api";
import {
  createWidgetRegistry,
  type RegisteredWidget,
} from "./widget-registry";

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
  async resolve({ context }) {
    return { status: `ok:${context.systemIds.join(",")}` };
  },
});

const problems = defineEmbedWidget({
  plugin: { pluginId: "demo" },
  id: "problems",
  surface: "entity-section",
  label: "Open problems",
  appliesTo: { entityKinds: ["component"] },
  dataSource: { procedure: "demo.listProblems", inputMapping: { systemIds: "systemIds" } },
  layout: { version: 1, root: { type: "list", items: { path: "problems" } } },
  dtoSchema: z.object({ problems: z.array(z.string()) }),
  async resolve() {
    return { problems: [] };
  },
});

const homeWidget = defineEmbedWidget({
  plugin: { pluginId: "demo" },
  id: "home",
  surface: "home",
  label: "Home thing",
  appliesTo: {},
  dataSource: { procedure: "demo.listSystems", inputMapping: {} },
  layout: { version: 1, root: { type: "text", markdown: "hi" } },
  dtoSchema: z.object({ ok: z.boolean() }),
  async resolve() {
    return { ok: true };
  },
});

function registryWith(...registrations: EmbedWidgetRegistration[]) {
  const registry = createWidgetRegistry();
  for (const registration of registrations) registry.register({ registration, plugin });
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
    openUrl: async ({ systemIds }: { systemIds: readonly string[] }) => `/systems/${systemIds[0]}`,
  };

  it("allows a global reader to see every bound system", async () => {
    const result = await resolveWidgetData({
      ...base,
      linkedSystemIds: ["sys_1", "sys_2"],
      readableSystemIds: ["sys_1", "sys_2"],
      runResolve: ({ systemIds }) => widget.resolve({ context: { systemIds, rpcClient: undefined as never, userClient: undefined as never, systemNames: new Map(), environment: "production", locale: "en" } }),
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
      runResolve: ({ systemIds }) => widget.resolve({ context: { systemIds, rpcClient: undefined as never, userClient: undefined as never, systemNames: new Map(), environment: "production", locale: "en" } }),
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

describe("resolveViewerWidgetData", () => {
  const widget = registryWith(homeWidget).get("demo.home") as RegisteredWidget;
  const base = {
    widget,
    runResolve: async () => ({ ok: true }),
    openUrl: async () => "/",
  };

  it("resolves for a signed-in user who has no linked system", async () => {
    const result = await resolveViewerWidgetData({ ...base, principalType: "user" });
    expect(result.ok && result.envelope.data).toEqual({ ok: true });
  });

  it("denies an anonymous caller without reading anything", async () => {
    let read = false;
    const result = await resolveViewerWidgetData({
      ...base,
      principalType: undefined,
      runResolve: async () => {
        read = true;
        return { ok: true };
      },
    });
    expect(result).toEqual({ ok: false, reason: "not-signed-in" });
    expect(read).toBe(false);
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

describe("resolveInstanceWidgetData", () => {
  const instance = defineEmbedWidget({
    plugin: { pluginId: "demo" },
    id: "fleet",
    surface: "home",
    scope: "instance",
    label: "Fleet",
    appliesTo: {},
    dataSource: { procedure: "demo.listSystems", inputMapping: {} },
    layout: { version: 1, root: { type: "text", markdown: "hi" } },
    dtoSchema: z.object({ ids: z.array(z.string()), more: z.boolean() }),
    async resolve({ context }) {
      return { ids: [...context.systemIds], more: context.systemIds.length > 1 };
    },
    isTruncated: (data) => data.more,
  });
  const widget = registryWith(instance).get("demo.fleet") as RegisteredWidget;
  const run = (systemIds: readonly string[]) => widget.resolve({ context: { systemIds, rpcClient: undefined as never, userClient: undefined as never, systemNames: new Map(), environment: "production", locale: "en" } });

  it("publishes the scope on the public descriptor", () => {
    const [descriptor] = listWidgets({
      registry: registryWith(instance),
      surface: "home",
      environment: "production",
      surfaceEnabled: true,
      disabledWidgetIds: [],
    });
    expect(descriptor?.scope).toBe("instance");
  });

  it("global-rule holder: resolves over every readable system and lifts the widget's truncation", async () => {
    const result = await resolveInstanceWidgetData({
      widget,
      readableSystemIds: ["a", "b"],
      filteredSystemIds: ["a", "b"],
      runResolve: ({ systemIds }) => run(systemIds),
      openUrl: async () => "/",
    });
    expect(result.ok && result.envelope.data).toEqual({ ids: ["a", "b"], more: true });
    expect(result.ok && result.envelope.truncated).toBe(true);
  });

  it("team-grant holder: never resolves over a system outside their readable set", async () => {
    const seen: string[][] = [];
    const result = await resolveInstanceWidgetData({
      widget,
      readableSystemIds: ["b"],
      filteredSystemIds: ["a", "b"],
      runResolve: async ({ systemIds }) => {
        seen.push([...systemIds]);
        return run(systemIds);
      },
      openUrl: async () => "/",
    });
    expect(seen).toEqual([["b"]]);
    expect(result.ok && result.envelope.truncated).toBe(false);
  });

  it("neither / service caller: denied without running the resolver", async () => {
    const result = await resolveInstanceWidgetData({
      widget,
      readableSystemIds: [],
      filteredSystemIds: [],
      runResolve: async () => {
        throw new Error("must not run");
      },
      openUrl: async () => "/",
    });
    expect(result).toEqual({ ok: false, reason: "no-readable-system" });
  });

  it("a filter matching nothing resolves over no systems (honest empty)", async () => {
    const result = await resolveInstanceWidgetData({
      widget,
      readableSystemIds: ["a"],
      filteredSystemIds: [],
      runResolve: ({ systemIds }) => run(systemIds),
      openUrl: async () => "/",
    });
    expect(result.ok && result.envelope.data).toEqual({ ids: [], more: false });
  });
});

describe("buildWidgetContext", () => {
  const service = { id: "service" } as never;
  const viewer = { id: "viewer" } as never;
  const base = {
    rpcClient: service,
    userClient: viewer,
    environment: "production",
    environmentId: undefined,
    systemNames: new Map([["s1", "One"]]),
    instance: true,
    filter: undefined,
    locale: "en",
    signal: undefined,
    principal: undefined,
  };

  it("carries the viewer's own client next to the service client, so widgets can read as the viewer", () => {
    const context = buildWidgetContext({ systemIds: ["s1"], input: base });
    expect(context.userClient).toBe(viewer);
    expect(context.rpcClient).toBe(service);
    expect(context.systemNames.get("s1")).toBe("One");
  });

  it("sets the environment id only when the provider resolved it", () => {
    expect(buildWidgetContext({ systemIds: [], input: base })).not.toHaveProperty("environmentId");
    expect(buildWidgetContext({ systemIds: [], input: { ...base, environmentId: "env-1" } }).environmentId).toBe("env-1");
  });

  it("passes the filter to an instance widget only", () => {
    const filter = { groupId: "g" };
    expect(buildWidgetContext({ systemIds: [], input: { ...base, filter } }).filter).toEqual(filter);
    expect(buildWidgetContext({ systemIds: [], input: { ...base, instance: false, filter } })).not.toHaveProperty("filter");
    expect(buildWidgetContext({ systemIds: [], input: base })).not.toHaveProperty("filter");
  });
});
