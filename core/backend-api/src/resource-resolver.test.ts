import { describe, expect, it } from "bun:test";
import { defineResource } from "@checkstack/common";
import { unregisterAllRegistriesByOwner } from "./owned-registry";
import {
  ResourceResolverRegistry,
  type ResourceResolver,
} from "./resource-resolver";

const typeOf = (pluginId: string, noun: string) =>
  defineResource({
    plugin: { pluginId },
    id: noun,
    label: noun,
    labelPlural: `${noun}s`,
    levels: {
      read: { description: "read" },
      manage: { description: "manage" },
    },
  }).type;

const resolver = (): ResourceResolver => ({
  resolve: async () => new Map(),
  search: async () => ({ items: [] }),
});

describe("ResourceResolverRegistry", () => {
  it("registers and resolves by qualified resource type", () => {
    const registry = new ResourceResolverRegistry();
    const r = resolver();
    registry.register({
      resourceType: typeOf("catalog", "system"),
      resolver: r,
      owner: { pluginId: "catalog" },
    });
    expect(registry.get("catalog.system")).toBe(r);
    expect(registry.has("catalog.system")).toBe(true);
    expect(registry.resolverTypes()).toEqual(["catalog.system"]);
  });

  it("throws on a duplicate type and keeps the first resolver", () => {
    const registry = new ResourceResolverRegistry();
    const first = resolver();
    registry.register({
      resourceType: typeOf("catalog", "system"),
      resolver: first,
      owner: { pluginId: "catalog" },
    });
    expect(() =>
      registry.register({
        resourceType: typeOf("catalog", "system"),
        resolver: resolver(),
        owner: { pluginId: "catalog" },
      }),
    ).toThrow(/catalog\.system/);
    expect(registry.get("catalog.system")).toBe(first);
  });

  it("rejects a resolver for another plugin's namespace", () => {
    const registry = new ResourceResolverRegistry();
    expect(() =>
      registry.register({
        resourceType: typeOf("catalog", "system"),
        resolver: resolver(),
        owner: { pluginId: "evil" },
      }),
    ).toThrow(/namespace of plugin 'catalog'/);
  });

  it("drops an uninstalled plugin's resolvers", () => {
    const registry = new ResourceResolverRegistry();
    registry.register({
      resourceType: typeOf("catalog", "system"),
      resolver: resolver(),
      owner: { pluginId: "catalog" },
    });
    registry.register({
      resourceType: typeOf("incident", "incident"),
      resolver: resolver(),
      owner: { pluginId: "incident" },
    });
    unregisterAllRegistriesByOwner({ pluginId: "catalog" });
    expect(registry.resolverTypes()).toEqual(["incident.incident"]);
  });
});
