import { describe, expect, it } from "bun:test";
import { bandItems } from "./band.logic";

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
