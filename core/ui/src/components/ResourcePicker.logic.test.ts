import { describe, expect, it } from "bun:test";

import {
  appendPage,
  removeId,
  resolveLocalResources,
  searchLocalResources,
  selectedIds,
  selectedLabel,
  toggleId,
} from "./ResourcePicker.logic";

describe("ResourcePicker logic", () => {
  it("normalizes single and multiple values to an id list", () => {
    expect(selectedIds(null)).toEqual([]);
    expect(selectedIds("")).toEqual([]);
    expect(selectedIds("a")).toEqual(["a"]);
    expect(selectedIds(["a", "", "b"])).toEqual(["a", "b"]);
  });

  it("toggles an id of a multiple selection", () => {
    expect(toggleId({ value: ["a"], id: "b" })).toEqual(["a", "b"]);
    expect(toggleId({ value: ["a", "b"], id: "a" })).toEqual(["b"]);
  });

  it("removes a selected id", () => {
    expect(removeId({ value: ["a", "b"], id: "a" })).toEqual(["b"]);
  });

  it("appends pages without duplicates", () => {
    expect(
      appendPage({
        loaded: [{ id: "a", name: "A" }],
        page: [
          { id: "a", name: "A" },
          { id: "b", name: "B" },
        ],
      }),
    ).toEqual([
      { id: "a", name: "A" },
      { id: "b", name: "B" },
    ]);
  });

  it("labels an unreadable selection by id", () => {
    expect(selectedLabel({ id: "x", name: null, accessible: false })).toBe("x");
    expect(selectedLabel({ id: "x", name: "Shop", accessible: true })).toBe("Shop");
  });
});

describe("local resource source", () => {
  const items = [
    { id: "3", name: "system-10" },
    { id: "1", name: "Billing" },
    { id: "2", name: "system-2" },
  ];

  it("sorts by name, filters by a case-insensitive substring and pages", () => {
    expect(searchLocalResources({ items, query: "", offset: 0 }).items.map((i) => i.id)).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(searchLocalResources({ items, query: " SYSTEM ", offset: 0 }).items.map((i) => i.id)).toEqual([
      "2",
      "3",
    ]);
    expect(searchLocalResources({ items, query: "", offset: 0, pageSize: 2 })).toEqual({
      items: [items[1], items[2]],
      hasMore: true,
    });
    expect(searchLocalResources({ items, query: "", offset: 2, pageSize: 2 })).toEqual({
      items: [items[0]],
      hasMore: false,
    });
  });

  it("keeps a selected id that is no longer listed, marked inaccessible", () => {
    expect(resolveLocalResources({ items, ids: ["1", "gone"] })).toEqual([
      { id: "1", name: "Billing", accessible: true },
      { id: "gone", name: null, accessible: false },
    ]);
  });
});

describe("withIndefiniteArticle (UX critic L2)", () => {
  it("says an before a vowel and a otherwise", async () => {
    const { withIndefiniteArticle } = await import("./ResourcePicker");
    expect(withIndefiniteArticle({ noun: "environment" })).toBe("an environment");
    expect(withIndefiniteArticle({ noun: "system" })).toBe("a system");
    expect(withIndefiniteArticle({ noun: "user" })).toBe("a user");
    expect(withIndefiniteArticle({ noun: "unit" })).toBe("a unit");
    expect(withIndefiniteArticle({ noun: "URL" })).toBe("a URL");
    expect(withIndefiniteArticle({ noun: "SLO" })).toBe("an SLO");
    expect(withIndefiniteArticle({ noun: "hour" })).toBe("an hour");
    expect(withIndefiniteArticle({ noun: "incident" })).toBe("an incident");
  });
});
