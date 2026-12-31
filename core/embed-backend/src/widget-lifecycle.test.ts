import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { coreHooks, type EmitHookFn } from "@checkstack/backend-api";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { type Logger } from "@checkstack/common";
import type { PluginMetadata } from "@checkstack/common";
import { defineEmbedWidget } from "@checkstack/embed-backend-api";
import {
  EMBED_WIDGET_SURFACE_DEFAULTS,
  embedResourceTypes,
  type EmbedWidgetSurfaceSettings,
} from "@checkstack/embed-common";
import { createWidgetLifecycle, diffSurfaceSettings } from "./widget-lifecycle";
import { createWidgetRegistry } from "./widget-registry";

const createMockLogger = (): Logger =>
  ({ debug() {}, info() {}, warn() {}, error() {} }) as unknown as Logger;

type Emitted = { id: string; payload: unknown };

function recorder() {
  const emitted: Emitted[] = [];
  const emitHook = (async ({ hook, payload }: { hook: { id: string }; payload: unknown }) => {
    emitted.push({ id: hook.id, payload });
  }) as unknown as EmitHookFn;
  return { emitted, emitHook };
}

const plugin = { pluginId: "demo", title: "Demo" } as PluginMetadata;
const widget = defineEmbedWidget({
  plugin: { pluginId: "demo" },
  id: "health",
  surface: "entity-card",
  label: "Health",
  appliesTo: { entityKinds: ["component"] },
  dataSource: { procedure: "demo.get", inputMapping: { systemIds: "systemIds" } },
  layout: { version: 1, root: { type: "statusDot", tone: "success" } },
  dtoSchema: z.object({ status: z.string() }),
  async resolve() {
    return { status: "healthy" };
  },
});

describe("embed widget lifecycle", () => {
  it("buffers announcements until the emitter exists, then flushes them", async () => {
    const { emitted, emitHook } = recorder();
    const lifecycle = createWidgetLifecycle();
    await lifecycle.created({ ids: ["demo.health"] });
    expect(emitted).toEqual([]);
    await lifecycle.ready({ emitHook, logger: createMockLogger() });
    expect(emitted).toEqual([
      {
        id: coreHooks.resourceCreated.id,
        payload: { resourceType: embedResourceTypes.widget, ids: ["demo.health"] },
      },
    ]);
  });

  it("emits updated with changedFields and deleted once ready", async () => {
    const { emitted, emitHook } = recorder();
    const lifecycle = createWidgetLifecycle();
    await lifecycle.ready({ emitHook, logger: createMockLogger() });
    await lifecycle.updated({ ids: ["demo.health"], changedFields: ["home"] });
    await lifecycle.deleted({ ids: ["demo.health"] });
    expect(emitted).toEqual([
      {
        id: coreHooks.resourceUpdated.id,
        payload: {
          resourceType: embedResourceTypes.widget,
          ids: ["demo.health"],
          changedFields: ["home"],
        },
      },
      {
        id: coreHooks.resourceDeleted.id,
        payload: { resourceType: embedResourceTypes.widget, ids: ["demo.health"] },
      },
    ]);
  });

  it("surfaces an emit failure, and emits nothing for no ids", async () => {
    const lifecycle = createWidgetLifecycle();
    await lifecycle.ready({
      emitHook: (async () => {
        throw new Error("bus down");
      }) as unknown as EmitHookFn,
      logger: createMockLogger(),
    });
    await expect(lifecycle.deleted({ ids: ["demo.health"] })).rejects.toThrow("bus down");
    const { emitted, emitHook } = recorder();
    const quiet = createWidgetLifecycle();
    await quiet.ready({ emitHook, logger: createMockLogger() });
    await quiet.updated({ ids: [], changedFields: ["home"] });
    expect(emitted).toEqual([]);
  });
});

describe("widget registry announces its lifecycle", () => {
  it("announces created on register and deleted when the plugin is uninstalled", async () => {
    const { emitted, emitHook } = recorder();
    const lifecycle = createWidgetLifecycle();
    await lifecycle.ready({ emitHook, logger: createMockLogger() });
    const registry = createWidgetRegistry({ lifecycle });
    registry.register({ registration: widget, plugin });
    await Promise.resolve();
    unregisterAllRegistriesByOwner({ pluginId: "demo" });
    await Promise.resolve();
    expect(emitted.map((e) => e.id)).toEqual([
      coreHooks.resourceCreated.id,
      coreHooks.resourceDeleted.id,
    ]);
    expect(emitted[0]?.payload).toEqual({
      resourceType: embedResourceTypes.widget,
      ids: ["demo.health"],
    });
  });

  it("logs an announcement that fails, and leaves the process running", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (error: unknown) => unhandled.push(error);
    process.on("unhandledRejection", onUnhandled);
    try {
      const errors: string[] = [];
      const lifecycle = createWidgetLifecycle();
      await lifecycle.ready({
        emitHook: (async () => {
          throw new Error("database down");
        }) as unknown as EmitHookFn,
        logger: { ...createMockLogger(), error: (message: string) => errors.push(message) } as Logger,
      });
      const registry = createWidgetRegistry({ lifecycle });
      registry.register({ registration: widget, plugin });
      unregisterAllRegistriesByOwner({ pluginId: "demo" });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
      expect(errors).toEqual([
        "Could not announce that embed widget demo.health was created: database down",
        "Could not announce that embed widget demo.health was deleted: database down",
      ]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("announces nothing for a rejected duplicate registration", async () => {
    const { emitted, emitHook } = recorder();
    const lifecycle = createWidgetLifecycle();
    await lifecycle.ready({ emitHook, logger: createMockLogger() });
    const registry = createWidgetRegistry({ lifecycle });
    registry.register({ registration: widget, plugin });
    emitted.length = 0;
    expect(() => registry.register({ registration: widget, plugin })).toThrow();
    await Promise.resolve();
    expect(emitted).toEqual([]);
    unregisterAllRegistriesByOwner({ pluginId: "demo" });
  });
});

describe("diffSurfaceSettings", () => {
  const widgets = [
    { qualifiedId: "demo.health", surface: "entity-card" as const },
    { qualifiedId: "demo.home", surface: "home" as const },
  ];
  const withSurface = (
    patch: Partial<EmbedWidgetSurfaceSettings>,
  ): EmbedWidgetSurfaceSettings => ({ ...EMBED_WIDGET_SURFACE_DEFAULTS, ...patch });

  it("names the widgets switched off or on and the surface they sit on", () => {
    const next = withSurface({
      entityCard: { enabled: true, disabledWidgetIds: ["demo.health"] },
    });
    expect(
      diffSurfaceSettings({
        previous: EMBED_WIDGET_SURFACE_DEFAULTS,
        next,
        widgets,
      }),
    ).toEqual({ ids: ["demo.health"], changedFields: ["entityCard"] });
    expect(
      diffSurfaceSettings({ previous: next, next: EMBED_WIDGET_SURFACE_DEFAULTS, widgets }),
    ).toEqual({ ids: ["demo.health"], changedFields: ["entityCard"] });
  });

  it("covers every widget of a surface that was switched off", () => {
    const next = withSurface({ home: { enabled: false, disabledWidgetIds: [] } });
    expect(
      diffSurfaceSettings({ previous: EMBED_WIDGET_SURFACE_DEFAULTS, next, widgets }),
    ).toEqual({ ids: ["demo.home"], changedFields: ["home"] });
  });

  it("reports nothing when the save changed nothing", () => {
    expect(
      diffSurfaceSettings({
        previous: EMBED_WIDGET_SURFACE_DEFAULTS,
        next: EMBED_WIDGET_SURFACE_DEFAULTS,
        widgets,
      }),
    ).toEqual({ ids: [], changedFields: [] });
  });
});

describe("surface settings wiring", () => {
  const widgets = [{ qualifiedId: "demo.demo.health", surface: "entity-card" as const }];
  const on = EMBED_WIDGET_SURFACE_DEFAULTS;
  const off: EmbedWidgetSurfaceSettings = {
    ...on,
    entityCard: { ...on.entityCard, enabled: !on.entityCard.enabled },
  };

  it("an update announces the widgets of the toggled surface with the touched key", async () => {
    const { createSurfaceSettingsLifecycle } = await import("./widget-lifecycle");
    const { emitted, emitHook } = recorder();
    const lifecycle = createWidgetLifecycle();
    await lifecycle.ready({ emitHook, logger: createMockLogger() });
    const wiring = createSurfaceSettingsLifecycle({ lifecycle, listWidgets: () => widgets });
    wiring.beforeChange({ previous: on });
    await wiring.onChange({ value: off });
    expect(emitted).toEqual([
      {
        id: coreHooks.resourceUpdated.id,
        payload: {
          resourceType: embedResourceTypes.widget,
          ids: ["demo.demo.health"],
          changedFields: ["entityCard"],
        },
      },
    ]);
  });

  it("the first write, an unchanged value and a second change after the hand-off emit nothing extra", async () => {
    const { createSurfaceSettingsLifecycle } = await import("./widget-lifecycle");
    const { emitted, emitHook } = recorder();
    const lifecycle = createWidgetLifecycle();
    await lifecycle.ready({ emitHook, logger: createMockLogger() });
    const wiring = createSurfaceSettingsLifecycle({ lifecycle, listWidgets: () => widgets });
    wiring.beforeChange({ previous: undefined });
    await wiring.onChange({ value: off });
    wiring.beforeChange({ previous: on });
    await wiring.onChange({ value: on });
    // a stray onChange without a captured previous value is ignored
    await wiring.onChange({ value: off });
    expect(emitted).toEqual([]);
  });
});
