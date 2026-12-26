import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { Versioned } from "@checkstack/common";
import { describe, test, expect } from "bun:test";
import { z } from "zod";
import type { PluginMetadata } from "@checkstack/common";
import {
  defineWidgetType,
  type WidgetResolveContext,
  type WidgetTypeRegistration,
  type WidgetTypeSpec,
} from "@checkstack/status-page-backend-api";
import {
  createWidgetTypeRegistry,
  subscriptionCategoryForSource,
} from "./widget-registry";

function meta(pluginId: string): PluginMetadata {
  return { pluginId } as unknown as PluginMetadata;
}

function def(
  over: Partial<
    Pick<
      WidgetTypeSpec<unknown, unknown>,
      "label" | "category" | "binding" | "rendererRemote"
    >
  > & { id: string },
): WidgetTypeRegistration {
  return defineWidgetType({
    id: over.id,
    label: over.label ?? over.id,
    description: "",
    category: over.category ?? "Content",
    binding: over.binding ?? "none",
    rendererRemote: over.rendererRemote,
    config: new Versioned({ version: 1, schema: z.object({}) }),
    dtoSchema: z.object({}),
    boundResources: () => [],
    resolvePublic: async () => ({}),
  });
}

const ctx: WidgetResolveContext = {
  rpcClient: { forPlugin: () => ({}) as never },
  cache: ({ loader }) => loader(),
  locale: "en",
  now: new Date(),
};

describe("createWidgetTypeRegistry", () => {
  test("qualifies the widget id with the registering plugin id", () => {
    const registry = createWidgetTypeRegistry();
    registry.register({ definition: def({ id: "banner" }), pluginMetadata: meta("statuspage") });

    const got = registry.get("statuspage.banner");
    expect(got?.qualifiedId).toBe("statuspage.banner");
    expect(got?.ownerPluginId).toBe("statuspage");
    expect(got?.id).toBe("banner");
  });

  test("get returns undefined for an unregistered qualified id", () => {
    const registry = createWidgetTypeRegistry();
    expect(registry.get("statuspage.ghost")).toBeUndefined();
  });

  test("list returns every registered widget across plugins", () => {
    const registry = createWidgetTypeRegistry();
    registry.register({ definition: def({ id: "text" }), pluginMetadata: meta("statuspage") });
    registry.register({ definition: def({ id: "uptime" }), pluginMetadata: meta("healthcheck") });

    const ids = registry.list().map((w) => w.qualifiedId).toSorted();
    expect(ids).toEqual(["healthcheck.uptime", "statuspage.text"]);
  });

  test("two plugins can register the same local id without colliding", () => {
    const registry = createWidgetTypeRegistry();
    registry.register({ definition: def({ id: "status" }), pluginMetadata: meta("a") });
    registry.register({ definition: def({ id: "status" }), pluginMetadata: meta("b") });

    expect(registry.get("a.status")?.ownerPluginId).toBe("a");
    expect(registry.get("b.status")?.ownerPluginId).toBe("b");
    expect(registry.list()).toHaveLength(2);
  });

  test("registering the same qualified id twice throws and keeps the first", () => {
    const registry = createWidgetTypeRegistry();
    registry.register({ definition: def({ id: "text", label: "Old" }), pluginMetadata: meta("statuspage") });
    expect(() =>
      registry.register({ definition: def({ id: "text", label: "New" }), pluginMetadata: meta("statuspage") }),
    ).toThrow(/Duplicate/);
    expect(registry.get("statuspage.text")?.label).toBe("Old");
    expect(registry.list()).toHaveLength(1);
  });

  test("a second alias-listed plugin registering the same id throws naming both plugins", () => {
    const registry = createWidgetTypeRegistry();
    const incidents = { ...def({ id: "incidents" }), idNamespace: "statuspage" };
    registry.register({ definition: incidents, pluginMetadata: meta("incident") });
    expect(() =>
      registry.register({ definition: incidents, pluginMetadata: meta("healthcheck") }),
    ).toThrow(/'incident'.*'healthcheck'/);
  });

  test("a plugin that is not on the alias list cannot squat the statuspage namespace", () => {
    const registry = createWidgetTypeRegistry();
    const squat = { ...def({ id: "fake" }), idNamespace: "statuspage" };
    expect(() =>
      registry.register({ definition: squat, pluginMetadata: meta("rogue") }),
    ).toThrow(/alias list/);
    expect(registry.get("statuspage.fake")).toBeUndefined();
  });

  test("a plugin cannot register into another plugin's namespace", () => {
    const registry = createWidgetTypeRegistry();
    const spoof = { ...def({ id: "x" }), idNamespace: "healthcheck" };
    expect(() =>
      registry.register({ definition: spoof, pluginMetadata: meta("rogue") }),
    ).toThrow(/alias list/);
  });

  test("the built-in statuspage alias is allowed for a domain plugin", () => {
    const registry = createWidgetTypeRegistry();
    registry.register({
      definition: { ...def({ id: "incidents" }), idNamespace: "statuspage" },
      pluginMetadata: meta("incident"),
    });
    const got = registry.get("statuspage.incidents");
    expect(got?.ownerPluginId).toBe("incident");
  });

  test("rejects a rendererRemote that is not an npm package name", () => {
    const registry = createWidgetTypeRegistry();
    expect(() =>
      registry.register({
        definition: def({ id: "r", rendererRemote: "https://evil.example/x.js" }),
        pluginMetadata: meta("acme"),
      }),
    ).toThrow(/not an npm package name/);
    expect(registry.list()).toHaveLength(0);
  });

  test("subscriber categories are qualified with the declaring plugin and deduped", () => {
    const registry = createWidgetTypeRegistry();
    const feed = (id: string, label: string) =>
      defineWidgetType({
        id,
        label: id,
        description: "",
        category: "Events",
        binding: "systems",
        subscriptionCategory: { id: "health", label, defaultEnabled: false },
        config: new Versioned({ version: 1, schema: z.object({}) }),
        dtoSchema: z.object({}),
        boundResources: () => [],
        resolvePublic: async () => ({}),
      });
    registry.register({ definition: feed("a", "Health"), pluginMetadata: meta("healthcheck") });
    registry.register({ definition: feed("b", "Health"), pluginMetadata: meta("healthcheck") });
    registry.register({ definition: def({ id: "plain" }), pluginMetadata: meta("acme") });
    expect(registry.listSubscriptionCategories()).toEqual([
      {
        id: "healthcheck.health",
        label: "Health",
        defaultEnabled: false,
        ownerPluginId: "healthcheck",
      },
    ]);
  });

  test("a notification maps to the category its source plugin owns", () => {
    const categories = [
      { id: "incident.incident", ownerPluginId: "incident" },
      { id: "healthcheck.health", ownerPluginId: "healthcheck" },
    ];
    expect(subscriptionCategoryForSource({ categories, sourcePluginId: "incident" })).toBe(
      "incident.incident",
    );
    expect(subscriptionCategoryForSource({ categories, sourcePluginId: "anomaly" })).toBeNull();
  });

  test("uninstalling a plugin removes only its widgets", () => {
    const registry = createWidgetTypeRegistry();
    registry.register({ definition: def({ id: "a" }), pluginMetadata: meta("p1") });
    registry.register({ definition: def({ id: "b" }), pluginMetadata: meta("p2") });
    unregisterAllRegistriesByOwner({ pluginId: "p1" });
    expect(registry.get("p1.a")).toBeUndefined();
    expect(registry.get("p2.b")).toBeDefined();
  });

  test("preserves the definition's own fields when qualifying", () => {
    const registry = createWidgetTypeRegistry();
    registry.register({
      definition: def({
        id: "remote",
        category: "Custom",
        binding: "system",
        rendererRemote: "@acme/widgets-frontend",
      }),
      pluginMetadata: meta("acme"),
    });

    const got = registry.get("acme.remote");
    expect(got?.category).toBe("Custom");
    expect(got?.binding).toBe("system");
    expect(got?.rendererRemote).toBe("@acme/widgets-frontend");
  });
});

describe("defineWidgetType", () => {
  const ConfigSchema = z.object({
    systemId: z.string(),
    days: z.number().default(30),
  });
  const DtoSchema = z.object({ label: z.string(), days: z.number() });

  const typed = defineWidgetType({
    id: "typed",
    label: "Typed",
    description: "",
    category: "Status",
    binding: "system",
    config: new Versioned({ version: 1, schema: ConfigSchema }),
    dtoSchema: DtoSchema,
    boundResources: (config) => [
      { resourceType: "catalog.system", resourceId: config.systemId },
    ],
    resolvePublic: async ({ config }) => ({
      label: config.systemId,
      days: config.days,
    }),
    resolveScopedSystems: async ({ config }) => new Set([config.systemId]),
  });

  test("handlers receive the parsed, defaulted config", async () => {
    expect(await typed.resolvePublic({ config: { systemId: "s1" }, ctx })).toEqual(
      { label: "s1", days: 30 },
    );
    expect(typed.boundResources({ systemId: "s1" })).toEqual([
      { resourceType: "catalog.system", resourceId: "s1" },
    ]);
    expect(
      await typed.resolveScopedSystems?.({ config: { systemId: "s2" }, ctx }),
    ).toEqual(new Set(["s2"]));
  });

  test("a malformed stored config throws before the handler runs", async () => {
    expect(() => typed.boundResources({ days: 1 })).toThrow();
    await expect(typed.resolvePublic({ config: { days: 1 }, ctx })).rejects.toThrow();
  });

  test("optional handlers stay absent when the spec omits them", () => {
    expect(typed.resolveDetail).toBeUndefined();
    expect(typed.assertBindingsReadable).toBeUndefined();
  });

  test("type level: a wrong shape does not compile", () => {
    const base = {
      id: "wrong",
      label: "Wrong",
      description: "",
      category: "Status",
      binding: "system" as const,
      config: new Versioned({ version: 1, schema: ConfigSchema }),
      dtoSchema: DtoSchema,
    };
    defineWidgetType({
      ...base,
      boundResources: () => [],
      // @ts-expect-error resolvePublic must return the dtoSchema's shape
      resolvePublic: async () => ({ label: "x" }),
    });
    defineWidgetType({
      ...base,
      // @ts-expect-error the config has no `groupId` field
      boundResources: (config) => [{ resourceType: "catalog.group", resourceId: config.groupId }],
      resolvePublic: async ({ config }) => ({ label: config.systemId, days: config.days }),
    });
    const registry = createWidgetTypeRegistry();
    const handWritten = {
      id: "hand",
      label: "Hand",
      description: "",
      category: "Status",
      binding: "none" as const,
      config: new Versioned({ version: 1, schema: z.unknown() }),
      dtoSchema: z.unknown(),
      boundResources: () => [],
      resolvePublic: async () => ({}),
    };
    // @ts-expect-error the registry only takes widgets built by defineWidgetType
    registry.register({ definition: handWritten, pluginMetadata: meta("test") });
    expect(true).toBe(true);
  });
});
