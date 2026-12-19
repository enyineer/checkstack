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

const allReadable = async ({ ids }: { ids: string[] }) => ids;

describe("applyResolvedLabels", () => {
  const system = resourceItem({ type: "catalog.system", id: "s1", label: "Old" });
  const deleted = resourceItem({
    type: "catalog.system",
    id: "gone",
    label: "Gone",
  });
  const hidden = resourceItem({
    type: "catalog.system",
    id: "private",
    label: "Secret name",
  });
  const unknownType = resourceItem({ type: "x.thing", id: "t1", label: "Kept" });
  const page: NavItem = {
    ...system,
    key: "p:home",
    target: { kind: "page", routeId: "home" },
    label: "Home",
  };

  it("refreshes names, omits deleted, unreadable and unresolvable resources, keeps pages", () => {
    const resolved: ResolvedNames = new Map([
      [
        "catalog.system",
        {
          readable: new Set(["s1", "gone"]),
          names: new Map([["s1", "Checkout API"]]),
        },
      ],
    ]);
    const result = applyResolvedLabels({
      items: [system, deleted, hidden, unknownType, page],
      resolved,
    });
    expect(result.map((i) => [i.key, i.label])).toEqual([
      ["r:catalog.system:s1", "Checkout API"],
      ["p:home", "Home"],
    ]);
  });

  it("keeps the stored label of a readable item when the resolver failed", () => {
    const resolved: ResolvedNames = new Map([
      ["catalog.system", { readable: new Set(["s1"]), names: undefined }],
    ]);
    const result = applyResolvedLabels({ items: [system, hidden], resolved });
    expect(result.map((i) => i.label)).toEqual(["Old"]);
  });
});

describe("refreshNavItemLabels", () => {
  it("calls each resolver once per type with every readable id (batched)", async () => {
    const resolve = mock(async ({ ids }: { ids: string[] }) =>
      new Map(
        ids
          .filter((id) => id !== "gone")
          .map((id) => [id, { id, name: `name-${id}` }]),
      ),
    );
    const resolver: ResourceResolver = {
      resolve,
      search: async () => ({ items: [] }),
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
      readableIds: allReadable,
    });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve.mock.calls[0][0].ids.toSorted()).toEqual(["a", "b", "gone"]);
    // x.thing has no resolver, so it cannot be access-checked and is hidden.
    expect(result.map((i) => i.label)).toEqual(["name-a", "name-b"]);
  });

  it("never passes an unreadable id to the resolver or shows its name", async () => {
    const resolve = mock(async ({ ids }: { ids: string[] }) =>
      new Map(ids.map((id) => [id, { id, name: `name-${id}` }])),
    );
    const registry = {
      get: (): ResourceResolver => ({ resolve, search: async () => ({ items: [] }) }),
    };
    const result = await refreshNavItemLabels({
      items: [
        resourceItem({ type: "catalog.system", id: "ok", label: "OK" }),
        resourceItem({ type: "catalog.system", id: "revoked", label: "Secret" }),
      ],
      registry,
      readableIds: async ({ ids }) => ids.filter((id) => id !== "revoked"),
    });
    expect(resolve.mock.calls[0][0].ids).toEqual(["ok"]);
    expect(result.map((i) => i.label)).toEqual(["name-ok"]);
  });

  it("hides every item of a type when the readability check fails", async () => {
    const onError = mock(() => {});
    const registry = {
      get: (): ResourceResolver => ({
        resolve: async ({ ids }) =>
          new Map(ids.map((id) => [id, { id, name: id }])),
        search: async () => ({ items: [] }),
      }),
    };
    const result = await refreshNavItemLabels({
      items: [resourceItem({ type: "catalog.system", id: "a", label: "A" })],
      registry,
      readableIds: async () => {
        throw new Error("auth down");
      },
      onError,
    });
    expect(result).toEqual([]);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("keeps stored labels of readable items when a resolver throws", async () => {
    const onError = mock(() => {});
    const registry = {
      get: (): ResourceResolver => ({
        resolve: async () => {
          throw new Error("down");
        },
        search: async () => ({ items: [] }),
      }),
    };
    const result = await refreshNavItemLabels({
      items: [resourceItem({ type: "catalog.system", id: "a", label: "A" })],
      registry,
      readableIds: allReadable,
      onError,
    });
    expect(result.map((i) => i.label)).toEqual(["A"]);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
