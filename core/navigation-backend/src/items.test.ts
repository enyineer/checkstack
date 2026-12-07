import { describe, expect, it, mock } from "bun:test";
import type { ResourceResolver } from "@checkstack/backend-api";
import type { NavItem } from "@checkstack/navigation-common";
import {
  applyResolvedLabels,
  refreshNavItemLabels,
  toNavItems,
  type ResolvedNames,
} from "./items";
import type { NavItemRow } from "./store";

const at = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 0, minutes));

function row(overrides: Partial<NavItemRow> & { key: string }): NavItemRow {
  return {
    kind: "star",
    target: { kind: "page", routeId: overrides.key },
    label: overrides.key,
    position: 0,
    visitedAt: at(0),
    createdAt: at(0),
    ...overrides,
  };
}

function resourceItem({
  type,
  id,
  label,
}: {
  type: string;
  id: string;
  label: string;
}): NavItem {
  return {
    key: `r:${type}:${id}`,
    kind: "star",
    target: { kind: "resource", resourceType: type, resourceId: id },
    label,
    position: 0,
    visitedAt: at(0),
    createdAt: at(0),
  };
}

describe("toNavItems", () => {
  it("drops rows whose target does not parse", () => {
    const items = toNavItems({
      rows: [
        row({ key: "good" }),
        row({ key: "bad", target: { kind: "link", url: "x" } }),
        row({ key: "worse", target: null }),
      ],
      kind: "star",
    });
    expect(items.map((i) => i.key)).toEqual(["good"]);
  });

  it("drops rows of the other kind", () => {
    const items = toNavItems({
      rows: [row({ key: "s" }), row({ key: "r", kind: "recent" })],
      kind: "star",
    });
    expect(items.map((i) => i.key)).toEqual(["s"]);
  });

  it("orders starred items by position", () => {
    const items = toNavItems({
      rows: [
        row({ key: "c", position: 2 }),
        row({ key: "a", position: 0 }),
        row({ key: "b", position: 1 }),
      ],
      kind: "star",
    });
    expect(items.map((i) => i.key)).toEqual(["a", "b", "c"]);
  });

  it("orders recent items newest first and caps them", () => {
    const items = toNavItems({
      rows: [
        row({ key: "old", kind: "recent", visitedAt: at(1) }),
        row({ key: "new", kind: "recent", visitedAt: at(3) }),
        row({ key: "mid", kind: "recent", visitedAt: at(2) }),
      ],
      kind: "recent",
      limit: 2,
    });
    expect(items.map((i) => i.key)).toEqual(["new", "mid"]);
  });
});

describe("applyResolvedLabels", () => {
  const system = resourceItem({ type: "catalog.system", id: "s1", label: "Old" });
  const deleted = resourceItem({
    type: "catalog.system",
    id: "gone",
    label: "Gone",
  });
  const unknownType = resourceItem({ type: "x.thing", id: "t1", label: "Kept" });
  const page: NavItem = {
    ...system,
    key: "p:home",
    target: { kind: "page", routeId: "home" },
    label: "Home",
  };

  it("refreshes names, omits deleted resources, keeps pages and unresolvable types", () => {
    const resolved: ResolvedNames = new Map([
      ["catalog.system", new Map([["s1", "Checkout API"]])],
      ["x.thing", undefined],
    ]);
    const result = applyResolvedLabels({
      items: [system, deleted, unknownType, page],
      resolved,
    });
    expect(result.map((i) => [i.key, i.label])).toEqual([
      ["r:catalog.system:s1", "Checkout API"],
      ["r:x.thing:t1", "Kept"],
      ["p:home", "Home"],
    ]);
  });
});

describe("refreshNavItemLabels", () => {
  it("calls each resolver once per type with every id (batched)", async () => {
    const resolveNames = mock(async (ids: string[]) =>
      new Map(ids.filter((id) => id !== "gone").map((id) => [id, `name-${id}`])),
    );
    const resolver: ResourceResolver = {
      resolveNames,
      search: async () => [],
    };
    const registry = {
      get: (type: string) => (type === "catalog.system" ? resolver : undefined),
    };
    const result = await refreshNavItemLabels({
      items: [
        resourceItem({ type: "catalog.system", id: "a", label: "A" }),
        resourceItem({ type: "catalog.system", id: "b", label: "B" }),
        resourceItem({ type: "catalog.system", id: "gone", label: "G" }),
        resourceItem({ type: "x.thing", id: "t", label: "T" }),
      ],
      registry,
    });
    expect(resolveNames).toHaveBeenCalledTimes(1);
    expect(resolveNames.mock.calls[0][0].toSorted()).toEqual(["a", "b", "gone"]);
    expect(result.map((i) => i.label)).toEqual(["name-a", "name-b", "T"]);
  });

  it("keeps stored labels when a resolver throws", async () => {
    const onError = mock(() => {});
    const registry = {
      get: (): ResourceResolver => ({
        resolveNames: async () => {
          throw new Error("down");
        },
        search: async () => [],
      }),
    };
    const result = await refreshNavItemLabels({
      items: [resourceItem({ type: "catalog.system", id: "a", label: "A" })],
      registry,
      onError,
    });
    expect(result.map((i) => i.label)).toEqual(["A"]);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
