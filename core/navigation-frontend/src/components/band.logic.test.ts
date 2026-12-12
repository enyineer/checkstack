import { describe, expect, it } from "bun:test";
import {
  bandItems,
  moveKey,
  applyOrder,
  siblingIdsByType,
} from "./band.logic";

const item = (key: string, position: number, visitedAt: number) => ({
  key,
  position,
  visitedAt: new Date(visitedAt),
});

describe("bandItems", () => {
  it("orders starred by position and recent newest first, minus starred", () => {
    const { starredEntries, recentEntries } = bandItems({
      starred: [item("b", 2, 0), item("a", 1, 0)],
      recent: [item("x", 0, 10), item("a", 0, 30), item("y", 0, 20)],
      hrefOf: (entry) => `/${entry.key}`,
    });
    expect(starredEntries.map((e) => e.item.key)).toEqual(["a", "b"]);
    expect(recentEntries.map((e) => e.item.key)).toEqual(["y", "x"]);
  });

  it("drops items no route can open", () => {
    const { starredEntries } = bandItems({
      starred: [item("gone", 1, 0), item("ok", 2, 0)],
      recent: [],
      hrefOf: (entry) => (entry.key === "gone" ? undefined : "/ok"),
    });
    expect(starredEntries).toEqual([{ item: item("ok", 2, 0), href: "/ok" }]);
  });
});

describe("siblingIdsByType", () => {
  it("groups resource ids per type, sorted and unique, skipping pages", () => {
    const resource = (resourceType: string, resourceId: string) => ({
      target: { kind: "resource" as const, resourceType, resourceId },
    });
    const result = siblingIdsByType({
      items: [
        resource("catalog.system", "b"),
        { target: { kind: "page" } },
        resource("catalog.system", "a"),
        resource("catalog.system", "b"),
        resource("incident.incident", "i"),
      ],
    });
    expect(result.get("catalog.system")).toEqual(["a", "b"]);
    expect(result.get("incident.incident")).toEqual(["i"]);
    expect(result.size).toBe(2);
  });
});

describe("moveKey", () => {
  const keys = ["a", "b", "c", "d"];
  it("moves an item to the position of another", () => {
    expect(moveKey({ keys, activeKey: "a", overKey: "c" })).toEqual(["b", "c", "a", "d"]);
    expect(moveKey({ keys, activeKey: "d", overKey: "b" })).toEqual(["a", "d", "b", "c"]);
  });
  it("ignores unknown keys and no-op moves", () => {
    expect(moveKey({ keys, activeKey: "x", overKey: "b" })).toEqual(keys);
    expect(moveKey({ keys, activeKey: "b", overKey: "b" })).toEqual(keys);
  });
});

describe("applyOrder", () => {
  const entries = ["a", "b", "c"].map((key) => ({ item: { key } }));
  it("keeps the order without a local order", () => {
    expect(applyOrder({ entries, order: undefined }).map((e) => e.item.key)).toEqual(["a", "b", "c"]);
  });
  it("sorts by the local order and keeps unlisted entries last", () => {
    expect(applyOrder({ entries, order: ["c", "a"] }).map((e) => e.item.key)).toEqual(["c", "a", "b"]);
  });
});
