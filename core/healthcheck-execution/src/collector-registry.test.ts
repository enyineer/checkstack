import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";
import { type CollectorStrategy } from "@checkstack/healthcheck-backend-api";
import type { PluginMetadata, TransportClient } from "@checkstack/common";
import { CollectorRegistryStore } from "./collector-registry";

const plugin = (pluginId: string): PluginMetadata => (testPluginMetadata({ pluginId }));

const transportPlugin = plugin("healthcheck-http");

function collector(
  id: string,
): CollectorStrategy<TransportClient<unknown, unknown>> {
  return {
    id,
    label: id,
    supportedPlugins: [transportPlugin],
    allowMultiple: false,
    config: new Versioned({
      version: 1,
      schema: z.object({}),
    }),
  } as unknown as CollectorStrategy<TransportClient<unknown, unknown>>;
}

describe("CollectorRegistryStore", () => {
  it("qualifies ids with the contributing plugin", () => {
    const registry = new CollectorRegistryStore();
    registry.register({
      collector: collector("request"),
      owner: plugin("collector-a"),
    });
    expect(
      registry.getCollector("collector-a.request")?.ownerPlugin.pluginId,
    ).toBe("collector-a");
    expect(
      registry.getCollectorsForPlugin({ pluginId: transportPlugin.pluginId }),
    ).toHaveLength(1);
  });

  it("throws on a duplicate, naming both plugins", () => {
    const registry = new CollectorRegistryStore();
    registry.register({
      collector: collector("request"),
      owner: plugin("collector-a"),
    });
    expect(() =>
      registry.register({
        collector: collector("request"),
        owner: plugin("collector-a"),
      }),
    ).toThrow(/Duplicate healthcheck\.collector "collector-a\.request"/);
  });

  it("removes a plugin's collectors on uninstall", () => {
    const registry = new CollectorRegistryStore();
    registry.register({
      collector: collector("request"),
      owner: plugin("collector-a"),
    });
    registry.register({
      collector: collector("other"),
      owner: plugin("collector-b"),
    });
    registry.unregisterByOwner({ pluginId: "collector-a" });
    expect(registry.getCollector("collector-a.request")).toBeUndefined();
    expect(registry.getCollectors()).toHaveLength(1);
  });

  it("withdraws one collector through the handle it got back", () => {
    const registry = new CollectorRegistryStore();
    const handle = registry.register({
      collector: collector("request"),
      owner: plugin("collector-a"),
    });
    registry.register({
      collector: collector("other"),
      owner: plugin("collector-a"),
    });
    handle.dispose();
    expect(registry.getCollector("collector-a.request")).toBeUndefined();
    expect(registry.getCollector("collector-a.other")).toBeDefined();
  });

  it("a handle from before an upgrade does not withdraw the new version's collector", () => {
    const registry = new CollectorRegistryStore();
    const args = { collector: collector("request"), owner: plugin("collector-a") };
    const old = registry.register(args);
    registry.unregisterByOwner({ pluginId: "collector-a" });
    const current = registry.register(args);

    old.dispose();
    expect(registry.getCollector("collector-a.request")).toBeDefined();
    current.dispose();
    expect(registry.getCollector("collector-a.request")).toBeUndefined();
  });
});
