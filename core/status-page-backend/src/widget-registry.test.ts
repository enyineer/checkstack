import { Versioned } from "@checkstack/backend-api";
import { describe, test, expect } from "bun:test";
import { z } from "zod";
import type { PluginMetadata } from "@checkstack/common";
import {
  createWidgetTypeRegistry,
  defineWidgetType,
  type WidgetResolveContext,
  type WidgetTypeRegistration,
  type WidgetTypeSpec,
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
  cache: (_key, loader) => loader(),
};

describe("createWidgetTypeRegistry", () => {
  test("qualifies the widget id with the registering plugin id", () => {
    const registry = createWidgetTypeRegistry();
    registry.register(def({ id: "banner" }), meta("statuspage"));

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
    registry.register(def({ id: "text" }), meta("statuspage"));
    registry.register(def({ id: "uptime" }), meta("healthcheck"));

    const ids = registry.list().map((w) => w.qualifiedId).toSorted();
    expect(ids).toEqual(["healthcheck.uptime", "statuspage.text"]);
  });

  test("two plugins can register the same local id without colliding", () => {
    const registry = createWidgetTypeRegistry();
    registry.register(def({ id: "status" }), meta("a"));
    registry.register(def({ id: "status" }), meta("b"));

    expect(registry.get("a.status")?.ownerPluginId).toBe("a");
    expect(registry.get("b.status")?.ownerPluginId).toBe("b");
    expect(registry.list()).toHaveLength(2);
  });

  test("re-registering the same qualified id overwrites the prior definition", () => {
    const registry = createWidgetTypeRegistry();
    registry.register(def({ id: "text", label: "Old" }), meta("statuspage"));
    registry.register(def({ id: "text", label: "New" }), meta("statuspage"));

    expect(registry.get("statuspage.text")?.label).toBe("New");
    expect(registry.list()).toHaveLength(1);
  });

  test("preserves the definition's own fields when qualifying", () => {
    const registry = createWidgetTypeRegistry();
    registry.register(
      def({
        id: "remote",
        category: "Custom",
        binding: "system",
        rendererRemote: "@acme/widgets-frontend",
      }),
      meta("acme"),
    );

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
    expect(typed.resolvePublic({ config: { days: 1 }, ctx })).rejects.toThrow();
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
    registry.register(handWritten, meta("test"));
    expect(true).toBe(true);
  });
});
