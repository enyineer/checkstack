import { describe, expect, it } from "bun:test";
import { unregisterAllRegistriesByOwner } from "@checkstack/backend-api/host";
import type { PluginMetadata } from "@checkstack/common";
import type { SystemHubContributor } from "@checkstack/catalog-backend-api";
import { createSystemHubRegistry } from "./registry";

const plugin = (pluginId: string) =>
  ({ pluginId }) as unknown as PluginMetadata;
const contributor = (sourceId: string): SystemHubContributor => ({
  label: sourceId,
  feedsReach: false,
  id: sourceId,
  access: { kind: "delegated" },
});

describe("system hub registry", () => {
  it("throws on a duplicate source id, naming both plugins", () => {
    const registry = createSystemHubRegistry();
    registry
      .extensionPoint({ plugin: plugin("a") } as never)
      .register(contributor("a.x"));
    expect(() =>
      registry
        .extensionPoint({ plugin: plugin("a") } as never)
        .register(contributor("a.x")),
    ).toThrow(/registered it twice/);
  });

  it("drops an uninstalled plugin's source and keeps the others", () => {
    const registry = createSystemHubRegistry();
    registry
      .extensionPoint({ plugin: plugin("hub-gone") } as never)
      .register(contributor("hub-gone"));
    registry
      .extensionPoint({ plugin: plugin("hub-keep") } as never)
      .register(contributor("hub-keep.k"));
    unregisterAllRegistriesByOwner({ pluginId: "hub-gone" });
    expect(registry.list().map((entry) => entry.contributor.id)).toEqual([
      "hub-keep.k",
    ]);
  });

  it("rejects a source id outside the contributing plugin's namespace", () => {
    const registry = createSystemHubRegistry();
    expect(() =>
      registry
        .extensionPoint({ plugin: plugin("rogue") } as never)
        .register(contributor("healthcheck")),
    ).toThrow(/source id must be "rogue"/);
    expect(() =>
      registry
        .extensionPoint({ plugin: plugin("rogue") } as never)
        .register(contributor("rogue-two")),
    ).toThrow(/source id must be "rogue"/);
  });
});
