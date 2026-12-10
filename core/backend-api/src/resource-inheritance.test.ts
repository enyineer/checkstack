import { describe, expect, it, mock } from "bun:test";
import { defineResource, type ResourceType } from "@checkstack/common";
import {
  ResourceInheritanceRegistry,
  type ResourceInheritanceEdge,
} from "./resource-inheritance";

/** A branded resource type for a test fixture (only `defineResource` mints one). */
const typeOf = (pluginId: string, noun: string) =>
  defineResource({ pluginId }, noun, {
    label: noun,
    levels: { read: { description: "read" }, manage: { description: "manage" } },
  }).type;

const edge = (qualified: string): ResourceInheritanceEdge => ({
  childType: typeOf(qualified.split(".")[0] ?? "x", qualified.split(".")[1] ?? "x"),
  parentType: "catalog.system",
  kind: "operational",
  parentsOf: async () => new Map(),
  childrenOf: async () => new Map(),
});

describe("ResourceInheritanceRegistry", () => {
  it("registers and looks up an edge by child type", () => {
    const registry = new ResourceInheritanceRegistry();
    registry.register(edge("incident.incident"));
    expect(registry.has("incident.incident")).toBe(true);
    expect(registry.get("incident.incident")?.parentType).toBe("catalog.system");
    expect(registry.has("catalog.system")).toBe(false);
  });

  it("re-registering replaces the edge", () => {
    const registry = new ResourceInheritanceRegistry();
    registry.register(edge("a.b"));
    registry.register({ ...edge("a.b"), kind: "configuration" });
    expect(registry.list()).toHaveLength(1);
    expect(registry.get("a.b")?.kind).toBe("configuration");
  });

  it("rejects a type that is its own parent", () => {
    const registry = new ResourceInheritanceRegistry();
    expect(() =>
      registry.register({ ...edge("catalog.system") }),
    ).toThrow(/own parent/);
  });

  it("lists the child types of a parent", () => {
    const registry = new ResourceInheritanceRegistry();
    registry.register(edge("incident.incident"));
    registry.register(edge("maintenance.maintenance"));
    expect(registry.childTypesOf("catalog.system").toSorted()).toEqual([
      "incident.incident",
      "maintenance.maintenance",
    ]);
    expect(registry.childTypesOf("other.parent")).toEqual([]);
  });

  it("notifies listeners of a link change and supports unsubscribe", async () => {
    const registry = new ResourceInheritanceRegistry();
    const listener = mock(async () => {});
    const off = registry.onLinksChanged(listener);
    await registry.linksChanged({ childType: "incident.incident" });
    expect(listener).toHaveBeenCalledWith({ childType: "incident.incident" });
    off();
    await registry.linksChanged({ childType: "incident.incident" });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("a failing listener never throws to the contributor", async () => {
    const registry = new ResourceInheritanceRegistry();
    registry.onLinksChanged(async () => {
      throw new Error("cache down");
    });
    const good = mock(async () => {});
    registry.onLinksChanged(good);
    await registry.linksChanged({ childType: "x.y" });
    expect(good).toHaveBeenCalled();
  });
});
