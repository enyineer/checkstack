import { describe, expect, it } from "bun:test";
import {
  filterSummary,
  runFilter,
  shouldOfferFilter,
  stepMatch,
  textMatchLines,
  textMatchRows,
} from "./filter.logic";
import { allContainerPaths, flattenVisible } from "./tree.logic";

const value = { data: { items: [{ id: "a1" }, { id: "b2" }], status: "ok" } };

describe("runFilter", () => {
  it("runs a JSONPath and returns matching paths", () => {
    const filter = runFilter({ query: "$.data.items[*].id", value, hasTree: true });
    expect(filter).toEqual({ kind: "jsonPath", paths: ["$.data.items[0].id", "$.data.items[1].id"] });
    expect(filterSummary({ filter })).toBe("This path matches 2 values");
  });

  it("reports one match in the singular", () => {
    const filter = runFilter({ query: "$.data.status", value, hasTree: true });
    expect(filterSummary({ filter })).toBe("This path matches 1 value");
  });

  it("treats other input as a text search", () => {
    const filter = runFilter({ query: " OK ", value, hasTree: true });
    expect(filter).toEqual({ kind: "text", needle: "ok" });
    expect(filterSummary({ filter, textMatches: 1 })).toBe("1 match");
  });

  it("uses text search without a tree", () => {
    expect(runFilter({ query: "$.x", value: undefined, hasTree: false }).kind).toBe("text");
  });

  it("is empty for a blank query", () => {
    const filter = runFilter({ query: "   ", value, hasTree: true });
    expect(filter).toEqual({ kind: "none" });
    expect(filterSummary({ filter })).toBeUndefined();
  });
});

describe("text matching", () => {
  it("matches row keys and scalar values", () => {
    const rows = flattenVisible({ value, expanded: allContainerPaths({ value }) });
    const matches = textMatchRows({ rows, needle: "b2" });
    expect(matches.map((index) => rows[index]!.path)).toEqual(["$.data.items[1].id"]);
    expect(textMatchRows({ rows, needle: "status" }).map((index) => rows[index]!.path)).toEqual(["$.data.status"]);
  });

  it("matches lines", () => {
    expect(textMatchLines({ lines: ["Alpha", "beta", "ALPHABET"], needle: "alpha" })).toEqual([0, 2]);
  });
});

describe("stepMatch", () => {
  it("steps forward and back with wrapping", () => {
    const matches = [3, 7, 9];
    expect(stepMatch({ matches, current: -1, backwards: false })).toBe(0);
    expect(stepMatch({ matches, current: -1, backwards: true })).toBe(2);
    expect(stepMatch({ matches, current: 2, backwards: false })).toBe(0);
    expect(stepMatch({ matches, current: 0, backwards: true })).toBe(2);
    expect(stepMatch({ matches: [], current: 0, backwards: false })).toBe(-1);
  });
});

describe("shouldOfferFilter", () => {
  it("leaves a flat handful of fields without a filter", () => {
    expect(shouldOfferFilter({ value: { occurrenceCount: 1, minutesSinceLastSeen: 3, pattern: "x" } })).toBe(false);
    expect(shouldOfferFilter({ value: 42 })).toBe(false);
    expect(shouldOfferFilter({ value: { empty: {} } })).toBe(false);
  });

  it("offers it for nested values", () => {
    expect(shouldOfferFilter({ value })).toBe(true);
    expect(shouldOfferFilter({ value: [{ id: 1 }] })).toBe(true);
  });

  it("offers it for many fields", () => {
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`f${index}`, index]));
    expect(shouldOfferFilter({ value: many })).toBe(true);
  });
});
