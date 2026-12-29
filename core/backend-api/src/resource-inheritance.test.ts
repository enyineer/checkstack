import { describe, expect, it, mock } from "bun:test";
import { defineResource, type ResourceType } from "@checkstack/common";
import { unregisterAllRegistriesByOwner } from "./owned-registry";
import {
  ResourceInheritanceRegistry,
  type ResourceInheritanceEdge,
} from "./resource-inheritance";

/** A branded resource type for a test fixture (only `defineResource` mints one). */
const typeOf = (pluginId: string, noun: string) =>
  defineResource({
    plugin: { pluginId },
    id: noun,
    label: noun,
    labelPlural: `${noun}s`,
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
    registry.register({ edge: edge("incident.incident"), owner: { pluginId: "incident" } });
    expect(registry.has("incident.incident")).toBe(true);
    expect(registry.get("incident.incident")?.parentType).toBe("catalog.system");
    expect(registry.has("catalog.system")).toBe(false);
  });

  it("throws when a type is registered twice, keeping the first edge", () => {
    const registry = new ResourceInheritanceRegistry();
    registry.register({ edge: edge("a.b"), owner: { pluginId: "a" } });
    expect(() =>
      registry.register({ edge: { ...edge("a.b"), kind: "configuration" }, owner: { pluginId: "a" } }),
    ).toThrow(/a\.b/);
    expect(registry.list()).toHaveLength(1);
    expect(registry.get("a.b")?.kind).toBe("operational");
  });

  it("rejects an edge for a type outside the contributing plugin's namespace", () => {
    const registry = new ResourceInheritanceRegistry();
    expect(() =>
      registry.register({ edge: edge("incident.incident"), owner: { pluginId: "evil" } }),
    ).toThrow(/namespace of plugin 'incident'/);
  });

  it("drops an uninstalled plugin's edges", () => {
    const registry = new ResourceInheritanceRegistry();
    registry.register({ edge: edge("incident.incident"), owner: { pluginId: "incident" } });
    registry.register({ edge: edge("maintenance.maintenance"), owner: { pluginId: "maintenance" } });
    unregisterAllRegistriesByOwner({ pluginId: "incident" });
    expect(registry.has("incident.incident")).toBe(false);
    expect(registry.childTypesOf("catalog.system")).toEqual(["maintenance.maintenance"]);
  });

  it("rejects a type that is its own parent", () => {
    const registry = new ResourceInheritanceRegistry();
    expect(() =>
      registry.register({ edge: { ...edge("catalog.system") }, owner: { pluginId: "catalog" } }),
    ).toThrow(/own parent/);
  });

  it("lists the child types of a parent", () => {
    const registry = new ResourceInheritanceRegistry();
    registry.register({ edge: edge("incident.incident"), owner: { pluginId: "incident" } });
    registry.register({ edge: edge("maintenance.maintenance"), owner: { pluginId: "maintenance" } });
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

describe("before a child loses its last parent link", () => {
  const edit = { childType: "incident.incident", childId: "i1" };

  it("asks only when no parent is left", async () => {
    const registry = new ResourceInheritanceRegistry();
    const listener = mock(async () => {});
    const off = registry.onLastLinkRemoval(listener);
    await registry.beforeLinksChange({ ...edit, parentIds: ["s1"] });
    expect(listener).not.toHaveBeenCalled();
    await registry.beforeLinksChange({ ...edit, parentIds: [] });
    expect(listener).toHaveBeenCalledWith(edit);
    off();
    await registry.beforeLinksChange({ ...edit, parentIds: [] });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("a failure reaches the contributor, so it does not write the edit", async () => {
    const registry = new ResourceInheritanceRegistry();
    registry.onLastLinkRemoval(async () => {
      throw new Error("auth is unreachable");
    });
    await expect(
      registry.beforeLinksChange({ ...edit, parentIds: [] }),
    ).rejects.toThrow("auth is unreachable");
  });
});

describe("parents leaving a container a child follows", () => {
  const container = { type: "catalog.group", id: "g1" };
  const following = () => {
    const registry = new ResourceInheritanceRegistry();
    const forgetLinks = mock(async () => {});
    registry.register({
      edge: {
        ...edge("statuspage.page"),
        viaContainers: {
          childrenLosingLinks: async ({ parentIds }) =>
            parentIds.includes("s1") ? ["p1"] : [],
          forgetLinks,
        },
      },
      owner: { pluginId: "statuspage" },
    });
    registry.register({
      edge: edge("incident.incident"),
      owner: { pluginId: "incident" },
    });
    return { registry, forgetLinks };
  };

  it("asks for the children that lose their last parent", async () => {
    const { registry } = following();
    const listener = mock(async (_child: unknown) => {});
    registry.onLastLinkRemoval(listener);
    const leave = (parentIds: string[]) =>
      registry.beforeParentsLeave({ parentType: "catalog.system", container, parentIds });
    await leave(["s2"]);
    await leave([]);
    expect(listener).not.toHaveBeenCalled();
    await leave(["s1"]);
    expect(listener.mock.calls).toEqual([
      [{ childType: "statuspage.page", childId: "p1" }],
    ]);
  });

  it("a failure reaches the caller, so the parents stay", async () => {
    const { registry } = following();
    registry.onLastLinkRemoval(async () => {
      throw new Error("auth is unreachable");
    });
    await expect(
      registry.beforeParentsLeave({
        parentType: "catalog.system",
        container,
        parentIds: ["s1"],
      }),
    ).rejects.toThrow("auth is unreachable");
  });

  it("reads the links of the followers anew after the edit", async () => {
    const { registry, forgetLinks } = following();
    const changed = mock(async (_change: unknown) => {});
    registry.onLinksChanged(changed);
    await registry.parentsRegrouped({ parentType: "catalog.system" });
    expect(forgetLinks).toHaveBeenCalledTimes(1);
    expect(changed.mock.calls).toEqual([[{ childType: "statuspage.page" }]]);
  });
});

describe("links-changed listener failures", () => {
  it("never fail the contributor, and are reported instead of swallowed", async () => {
    const reported: Array<{ childType: string; error: unknown }> = [];
    const registry = new ResourceInheritanceRegistry({
      onListenerError: (failure) => reported.push(failure),
    });
    const ok: string[] = [];
    registry.onLinksChanged(() => {
      throw new Error("cache down");
    });
    registry.onLinksChanged(({ childType }) => {
      ok.push(childType);
    });
    await registry.linksChanged({ childType: "incident.incident" });
    expect(ok).toEqual(["incident.incident"]);
    expect(reported).toHaveLength(1);
    expect(reported[0]?.childType).toBe("incident.incident");
    expect(String(reported[0]?.error)).toContain("cache down");
  });
});
