import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  createFrontendPlugin,
  createSlotExtension,
  defineDashboardWidget,
  defineHeadless,
  defineMetadataExtension,
  extensionScope,
  TOUR_CHAPTERS_SLOT_ID,
  type Extension,
} from "./plugin";
import { pluginRegistry } from "./plugin-registry";
import { getMentionProvider } from "./mentions";
import { createSlot, DashboardSlot, ShellHeadlessSlot } from "./slots";

const Noop = () => null;
const TabSlot = createSlot<{ systemId: string }, { label: string }>("test.tabs");
const ActionSlot = createSlot<undefined, { run: () => void }>("test.actions");

describe("branded extensions", () => {
  it("rejects a raw literal in FrontendPlugin.extensions", () => {
    createFrontendPlugin({
      metadata: { pluginId: "raw" },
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
      priority: 5,
      title: "Widget",
      description: "A widget",
      defaultSize: { w: 6, h: 4 },
      load,
    });
    expect(ext.slot.id).toBe(DashboardSlot.id);
    expect(ext.load).toBe(load);
    expect(ext.metadata).toMatchObject({
      priority: 5,
      title: "Widget",
      description: "A widget",
      defaultSize: { w: 6, h: 4 },
    });
  });
});

describe("extensionScope", () => {
  const scope = extensionScope({ pluginId: "incident" });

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
    const widget = scope.dashboardWidget({ id: "upcoming", component: Noop });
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
    const foreign = extensionScope({ pluginId: "catalog", idPrefix: "automation" });
    expect(foreign.fullId("system-tab.automations")).toBe(
      "automation.system-tab.automations",
    );
  });
});

describe("createFrontendPlugin", () => {
  beforeEach(() => pluginRegistry.reset());
  afterEach(() => pluginRegistry.reset());

  it("turns `tour` into the <pluginId>.tour extension and keeps `apis` optional", () => {
    const contribution = { chapters: [], steps: [], exempt: [] };
    const stepDone = { "demo.start/one": () => true };
    const plugin = createFrontendPlugin({
      metadata: { pluginId: "demo" },
      extensions: [defineHeadless({ id: "demo.sync", component: Noop })],
      tour: { contribution, stepDone },
    });
    expect(plugin.apis).toBeUndefined();
    expect((plugin as { tour?: unknown }).tour).toBeUndefined();
    expect(plugin.extensions?.map((e) => e.id)).toEqual(["demo.sync", "demo.tour"]);
    const tourExt = plugin.extensions?.at(-1) as Extension;
    expect(tourExt.slot.id).toBe(TOUR_CHAPTERS_SLOT_ID);
    expect(tourExt.metadata).toEqual({ contribution, stepDone });
    expect(tourExt.component).toBeUndefined();
  });

  it("returns a plugin without a tour untouched", () => {
    const plugin = createFrontendPlugin({ metadata: { pluginId: "plain" } });
    expect(plugin.extensions).toBeUndefined();
  });

  it("installs declared mention routes when the plugin registers", () => {
    const toRoute = ({ id }: { id: string }) => `/things/${id}`;
    expect(getMentionProvider({ type: "demo.thing" })).toBeUndefined();
    pluginRegistry.register(
      createFrontendPlugin({
        metadata: { pluginId: "demo" },
        mentions: [{ type: "demo.thing", displayName: "Things", toRoute }],
      }),
    );
    expect(getMentionProvider({ type: "demo.thing" })?.toRoute({ id: "7" })).toBe(
      "/things/7",
    );
  });
});
