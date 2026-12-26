import { describe, expect, it } from "bun:test";
import { sameIds } from "./layout.logic";

describe("sameIds", () => {
  it("ignores order and compares membership", () => {
    expect(sameIds({ a: ["a", "b"], b: ["b", "a"] })).toBe(true);
    expect(sameIds({ a: ["a"], b: ["a", "b"] })).toBe(false);
    expect(sameIds({ a: ["a", "c"], b: ["a", "b"] })).toBe(false);
    expect(sameIds({ a: [], b: [] })).toBe(true);
  });
});
