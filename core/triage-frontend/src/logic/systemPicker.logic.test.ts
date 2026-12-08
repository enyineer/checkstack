import { describe, expect, it } from "bun:test";
import {
  SYSTEM_PICKER_PAGE_SIZE,
  pageOffset,
  pickerRangeLabel,
  rememberNames,
  toggleSelection,
} from "./systemPicker.logic";

describe("pageOffset", () => {
  it("is the page times the page size, never negative", () => {
    expect(pageOffset({ page: 0 })).toBe(0);
    expect(pageOffset({ page: 2 })).toBe(2 * SYSTEM_PICKER_PAGE_SIZE);
    expect(pageOffset({ page: -3 })).toBe(0);
  });
});

describe("pickerRangeLabel", () => {
  it("describes the visible slice of the match count", () => {
    expect(pickerRangeLabel({ offset: 0, shown: 25, total: 130 })).toBe("1-25 of 130");
    expect(pickerRangeLabel({ offset: 125, shown: 5, total: 130 })).toBe("126-130 of 130");
  });

  it("says so when nothing matches", () => {
    expect(pickerRangeLabel({ offset: 0, shown: 0, total: 0 })).toBe("0 results");
  });
});

describe("toggleSelection", () => {
  it("adds once and removes by id", () => {
    const one = toggleSelection({ selectedIds: [], id: "a", on: true });
    const two = toggleSelection({ selectedIds: one, id: "b", on: true });
    expect(toggleSelection({ selectedIds: two, id: "a", on: true })).toEqual(["b", "a"]);
    expect(toggleSelection({ selectedIds: two, id: "a", on: false })).toEqual(["b"]);
  });
});

describe("rememberNames", () => {
  it("keeps earlier names and adds the new page's", () => {
    const first = rememberNames({
      known: new Map(),
      systems: [{ id: "a", name: "Alpha" }],
    });
    const next = rememberNames({ known: first, systems: [{ id: "b", name: "Beta" }] });
    expect([...next.entries()]).toEqual([
      ["a", "Alpha"],
      ["b", "Beta"],
    ]);
    expect(first.has("b")).toBe(false);
  });
});
