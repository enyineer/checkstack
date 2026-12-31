import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import { migrationChain, Versioned } from "@checkstack/common";
import {
  createBuildingBlocksRegistry,
  stampPanelDocuments,
} from "./building-blocks";
import { createSnapshotReaderRegistry } from "./snapshots";
import { testRegistry } from "./ai/test-fixtures";

const widget = {
  id: "demo.panel",
  label: "Panel",
  description: "A panel",
  defaultSize: { w: 6, h: 6 },
};

describe("building blocks registry", () => {
  it("throws on a duplicate widget, naming the plugin", () => {
    const registry = createBuildingBlocksRegistry();
    registry.registerWidget(widget, { owner: { pluginId: "demo" } });
    expect(() =>
      registry.registerWidget(widget, { owner: { pluginId: "demo" } }),
    ).toThrow(/Duplicate dashboards.widget "demo.panel"/);
  });

  it("rejects a widget or data source in another plugin's namespace", () => {
    const registry = createBuildingBlocksRegistry();
    expect(() =>
      registry.registerWidget(widget, { owner: { pluginId: "evil" } }),
    ).toThrow(/namespace of plugin 'demo'/);
    const [source] = testRegistry().dataSources();
    expect(() =>
      registry.registerDataSource(source, { owner: { pluginId: "evil" } }),
    ).toThrow(/namespace of plugin 'metricstream'/);
  });

  it("accepts a declared alias namespace only for the declaring owner", () => {
    const registry = createBuildingBlocksRegistry();
    const core = { ...widget, id: "dashboard.welcome" };
    expect(() =>
      registry.registerWidget(core, { owner: { pluginId: "dashboards" } }),
    ).toThrow();
    registry.registerWidget(core, {
      owner: { pluginId: "dashboards" },
      allowedNamespaces: ["dashboard"],
    });
    expect(registry.getWidget("dashboard.welcome")).toBeDefined();
  });

  it("drops a plugin's blocks and snapshot readers on uninstall", () => {
    const registry = createBuildingBlocksRegistry();
    const readers = createSnapshotReaderRegistry();
    registry.registerWidget(widget, { owner: { pluginId: "demo" } });
    registry.registerWidget(
      { ...widget, id: "other.panel" },
      { owner: { pluginId: "other" } },
    );
    readers.register({
      dataSourceId: "demo.src",
      reader: { read: async () => [] } as never,
      owner: { pluginId: "demo" },
    });
    expect(() =>
      readers.register({
        dataSourceId: "demo.src",
        reader: { read: async () => [] } as never,
        owner: { pluginId: "demo" },
      }),
    ).toThrow(/Duplicate/);
    unregisterAllRegistriesByOwner({ pluginId: "demo" });
    expect(registry.getWidget("demo.panel")).toBeUndefined();
    expect(registry.getWidget("other.panel")).toBeDefined();
    expect(readers.get("demo.src")).toBeUndefined();
  });
});

describe("stampPanelDocuments", () => {
  const panel = (
    query: Record<string, unknown>,
    options: Record<string, unknown>,
  ) => ({
    id: "p",
    type: "dashboards.stat",
    title: "",
    gridPos: { x: 0, y: 0, w: 4, h: 4 },
    queries: [{ refId: "A", dataSourceId: "demo.src", query, hidden: false }],
    options,
  });

  const step = (fromVersion: number) => ({
    fromVersion,
    toVersion: fromVersion + 1,
    description: "no change",
    migrate: (document: Record<string, unknown>) => document,
  });
  const queryAtVersion3 = new Versioned({
    version: 3,
    schema: z.record(z.string(), z.unknown()),
    migrations: migrationChain<Record<string, unknown>>().step(step(1)).step(step(2)),
  });

  it("stamps unversioned queries and builtin options with the current version", () => {
    const [stamped] = stampPanelDocuments({
      panels: [panel({ a: 1 }, {})],
      getDataSource: () => ({ query: queryAtVersion3 }),
    });
    expect(stamped?.queries[0]?.query).toEqual({ a: 1, $v: 3 });
    expect(stamped?.options).toEqual({ $v: 1 });
  });

  it("keeps an existing stamp and skips unknown data sources", () => {
    const [kept] = stampPanelDocuments({
      panels: [panel({ $v: 2 }, { $v: 1 })],
      getDataSource: () => ({ query: queryAtVersion3 }),
    });
    expect(kept?.queries[0]?.query).toEqual({ $v: 2 });
    const [unknown] = stampPanelDocuments({
      panels: [panel({ a: 1 }, {})],
      getDataSource: () => undefined,
    });
    expect(unknown?.queries[0]?.query).toEqual({ a: 1 });
  });
});
