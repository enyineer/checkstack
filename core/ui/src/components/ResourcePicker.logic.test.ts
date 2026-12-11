import { describe, expect, it } from "bun:test";

import {
  appendPage,
  nextValue,
  removeValue,
  selectedIds,
  selectedLabel,
} from "./ResourcePicker.logic";

describe("ResourcePicker logic", () => {
  it("normalizes single and multiple values to an id list", () => {
    expect(selectedIds(undefined)).toEqual([]);
    expect(selectedIds("")).toEqual([]);
    expect(selectedIds("a")).toEqual(["a"]);
    expect(selectedIds(["a", "", "b"])).toEqual(["a", "b"]);
  });

  it("replaces for single and toggles for multiple", () => {
    expect(nextValue({ value: "a", id: "b", multiple: false })).toBe("b");
    expect(nextValue({ value: ["a"], id: "b", multiple: true })).toEqual(["a", "b"]);
    expect(nextValue({ value: ["a", "b"], id: "a", multiple: true })).toEqual(["b"]);
  });

  it("removes a selected id", () => {
    expect(removeValue({ value: "a", id: "a", multiple: false })).toBeUndefined();
    expect(removeValue({ value: ["a", "b"], id: "a", multiple: true })).toEqual(["b"]);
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
