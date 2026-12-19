import { describe, expect, it } from "bun:test";
import { filterSuggestions, moveActive } from "./SuggestInput.logic";

const HEADERS = ["Accept", "Authorization", "Content-Type", "X-API-Key"];

describe("filterSuggestions", () => {
  it("offers the first suggestions for an empty query", () => {
    expect(filterSuggestions({ suggestions: HEADERS, query: "", limit: 2 })).toEqual([
      "Accept",
      "Authorization",
    ]);
  });
  it("puts prefix matches before substring matches, ignoring case", () => {
    expect(filterSuggestions({ suggestions: HEADERS, query: "a" })).toEqual([
      "Accept",
      "Authorization",
      "X-API-Key",
    ]);
  });
  it("drops an exact match: nothing left to complete", () => {
    expect(filterSuggestions({ suggestions: HEADERS, query: "accept" })).toEqual([]);
  });
});

describe("moveActive", () => {
  it("clamps at both ends and is -1 for an empty list", () => {
    expect(moveActive({ active: 0, count: 3, direction: "up" })).toBe(0);
    expect(moveActive({ active: 2, count: 3, direction: "down" })).toBe(2);
    expect(moveActive({ active: -1, count: 3, direction: "down" })).toBe(0);
    expect(moveActive({ active: 0, count: 0, direction: "down" })).toBe(-1);
  });
});
