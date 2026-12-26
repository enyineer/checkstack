import { testPluginMetadata } from "@checkstack/common";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  createFrontendPlugin,
  createSlotExtension,
  defineApi,
  defineDashboardWidget,
  defineHeadless,
  defineMetadataExtension,
  extensionScope,
} from "./plugin";
import { hostPluginRegistry } from "./plugin-registry";
import { getMentionProvider } from "./mentions";
import { createApiRef } from "./api-ref";
import { createSlot, DashboardSlot, ShellHeadlessSlot } from "./slots";

const Noop = () => null;
const TabSlot = createSlot<{ systemId: string }, { label: string }>({ plugin: { pluginId: "test" }, id: "tabs" });
const ActionSlot = createSlot<undefined, { run: () => void }>({ plugin: { pluginId: "test" }, id: "actions" });

describe("branded extensions", () => {
  it("rejects a raw literal in FrontendPlugin.extensions", () => {
    createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "raw" }),
      extensions: [
        // @ts-expect-error - only createSlotExtension / define* output compiles
        { id: "raw.thing", slot: ShellHeadlessSlot, component: Noop },
      ],
    });
  });

  it("requires metadata when the slot declares it, and types it against the slot", () => {
    // @ts-expect-error - the slot declares metadata, so it is required
    createSlotExtension(TabSlot, { id: "a.tab", component: Noop });
    // @ts-expect-error - metadata must match the slot's metadata type
    createSlotExtension(TabSlot, { id: "a.tab", component: Noop, metadata: { label: 1 } });
    const ok = createSlotExtension(TabSlot, {
      id: "a.tab",
      component: Noop,
      metadata: { label: "Tab" },
    });
    expect(ok.metadata).toEqual({ label: "Tab" });
  });

  it("builds a metadata-only extension without a component", () => {
    const run = () => {};
    const ext = defineMetadataExtension(ActionSlot, {
      id: "a.action",
      metadata: { run },
    });
    expect(ext.component).toBeUndefined();
    expect(ext.load).toBeUndefined();
    expect(ext.metadata?.run).toBe(run);
    // @ts-expect-error - metadata is required for a metadata-only extension
    defineMetadataExtension(ActionSlot, { id: "a.action" });
  });

  it("builds a headless extension for the shell headless slot", () => {
    const ext = defineHeadless({ id: "a.sync", component: Noop });
    expect(ext.slot.id).toBe(ShellHeadlessSlot.id);
    expect(ext.component).toBe(Noop);
  });

  it("builds a dashboard widget with its picker metadata", () => {
    const load = async () => ({ default: Noop });
    const ext = defineDashboardWidget({
      id: "a.widget",
      order: 5,
      title: "Widget",
      description: "A widget",
      defaultSize: { w: 6, h: 4 },
      load,
    });
    expect(ext.slot.id).toBe(DashboardSlot.id);
    expect(ext.load).toBe(load);
    expect(ext.metadata).toMatchObject({
      order: 5,
      title: "Widget",
      description: "A widget",
      defaultSize: { w: 6, h: 4 },
    });
  });
});

describe("extensionScope", () => {
  const scope = extensionScope({ plugin: { pluginId: "incident" } });

  it("prefixes local ids with the plugin id", () => {
    expect(scope.fullId("system-tab.incidents")).toBe(
      "incident.system-tab.incidents",
    );
    const slotExt = scope.slot(TabSlot, {
      id: "system-tab.incidents",
      component: Noop,
      metadata: { label: "Incidents" },
    });
    const metaExt = scope.metadata(ActionSlot, {
      id: "system-action.declare",
      metadata: { run: () => {} },
    });
    const headless = scope.headless({ id: "mention-registrar", component: Noop });
    const widget = scope.dashboardWidget({ id: "upcoming", title: "Upcoming", component: Noop });
    expect([slotExt, metaExt, headless, widget].map((e) => e.id)).toEqual([
      "incident.system-tab.incidents",
      "incident.system-action.declare",
      "incident.mention-registrar",
      "incident.upcoming",
    ]);
  });

  it("refuses an id that already carries the prefix", () => {
    expect(() =>
      scope.headless({ id: "incident.mention-registrar", component: Noop }),
    ).toThrow(/already starts with "incident\."/);
  });

  it("supports a different prefix where persisted ids carry another feature's name", () => {
    const foreign = extensionScope({ plugin: { pluginId: "catalog" }, idPrefix: "automation" });
    expect(foreign.fullId("system-tab.automations")).toBe(
      "automation.system-tab.automations",
    );
  });
});

describe("defineApi", () => {
  interface WeatherApi {
    forecast: () => number;
  }
  const weatherApiRef = createApiRef<WeatherApi>({ plugin: { pluginId: "weather" }, id: "api" });
  const metadata = testPluginMetadata({ pluginId: "weather" });

  it("accepts a factory that builds what the ref promises", () => {
    const otherRef = createApiRef<{ now: () => number }>({ plugin: { pluginId: "weather" }, id: "clock" });
    const api = defineApi({
      ref: weatherApiRef,
      factory: ({ get }) => ({ forecast: () => get(otherRef).now() }),
    });
    expect(createFrontendPlugin({ metadata, apis: [api] }).apis).toEqual([api]);
  });

  it("rejects a factory of another type and a raw literal", () => {
    defineApi({
      ref: weatherApiRef,
      // @ts-expect-error `forcast` is not the ref's `forecast`
      factory: () => ({ forcast: 42 }),
    });
    const raw = createFrontendPlugin({
      metadata,
      // @ts-expect-error only defineApi connects a ref to its factory
      apis: [{ ref: weatherApiRef, factory: () => ({ forcast: 42 }) }],
    });
    expect(raw.apis).toHaveLength(1);
  });
});

describe("createFrontendPlugin", () => {
  beforeEach(() => hostPluginRegistry.reset());
  afterEach(() => hostPluginRegistry.reset());

  it("keeps `apis` optional and carries no field for specific platform plugins", () => {
    const plugin = createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "demo" }),
      extensions: [defineHeadless({ id: "demo.sync", component: Noop })],
    });
    expect(plugin.apis).toBeUndefined();
    expect(plugin.extensions?.map((e) => e.id)).toEqual(["demo.sync"]);
  });

  it("returns the plugin as declared", () => {
    const plugin = createFrontendPlugin({ metadata: testPluginMetadata({ pluginId: "plain" }) });
    expect(plugin.extensions).toBeUndefined();
  });

  it("installs declared mention routes when the plugin registers", () => {
    const toRoute = ({ id }: { id: string }) => `/things/${id}`;
    expect(getMentionProvider({ type: "demo.thing" })).toBeUndefined();
    hostPluginRegistry.register(
      createFrontendPlugin({
        metadata: testPluginMetadata({ pluginId: "demo" }),
        mentions: [{ type: "demo.thing", label: "Things", toRoute }],
      }),
    );
    expect(getMentionProvider({ type: "demo.thing" })?.toRoute({ id: "7" })).toBe(
      "/things/7",
    );
  });
});

describe("optional slot metadata", () => {
  interface TabMeta {
    label: string;
    order?: number;
  }
  interface HintMeta {
    order?: number;
    badge?: string;
  }
  const RequiredSlot = createSlot<undefined, TabMeta>({ plugin: { pluginId: "test" }, id: "required-meta" });
  const OptionalSlot = createSlot<undefined, HintMeta>({ plugin: { pluginId: "test" }, id: "optional-meta" });
  const DefaultSlot = createSlot({ plugin: { pluginId: "test" }, id: "default-meta" });
  const NoneSlot = createSlot<undefined, undefined>({ plugin: { pluginId: "test" }, id: "no-meta" });

  it("requires metadata when a field is required and lets a filler omit it when every field is optional", () => {
    // @ts-expect-error `label` is required, so metadata is required
    createSlotExtension(RequiredSlot, { id: "a.required", component: Noop });
    expect(
      createSlotExtension(RequiredSlot, {
        id: "a.required",
        metadata: { label: "Tab" },
        component: Noop,
      }).metadata,
    ).toEqual({ label: "Tab" });

    // Every field optional: no metadata needed, and optional fields can be added
    // to the slot later without breaking this filler.
    expect(createSlotExtension(OptionalSlot, { id: "a.optional", component: Noop }).metadata).toBeUndefined();
    expect(
      createSlotExtension(OptionalSlot, {
        id: "a.optional2",
        metadata: { order: 3 },
        component: Noop,
      }).metadata,
    ).toEqual({ order: 3 });

    // The `createSlot` default is the shared ordering vocabulary.
    createSlotExtension(DefaultSlot, { id: "a.default", component: Noop });
    createSlotExtension(DefaultSlot, { id: "a.default2", metadata: { order: 1 }, component: Noop });
    // @ts-expect-error `priority` is not part of the ordering vocabulary
    createSlotExtension(DefaultSlot, { id: "a.default3", metadata: { priority: 1 }, component: Noop });

    // A slot that declares `undefined` metadata forbids it.
    createSlotExtension(NoneSlot, { id: "a.none", component: Noop });
    // @ts-expect-error this slot takes no metadata
    createSlotExtension(NoneSlot, { id: "a.none2", metadata: { order: 1 }, component: Noop });
  });
});
