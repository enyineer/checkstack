import { describe, expect, it } from "bun:test";
import { sameSystems } from "./linkedSystems.logic";

describe("sameSystems", () => {
  it("ignores the order", () => {
    expect(sameSystems({ a: ["a", "b"], b: ["b", "a"] })).toBe(true);
    expect(sameSystems({ a: [], b: [] })).toBe(true);
  });

  it("sees a system that was added, removed or swapped", () => {
    expect(sameSystems({ a: ["a"], b: ["a", "b"] })).toBe(false);
    expect(sameSystems({ a: ["a", "b"], b: ["a"] })).toBe(false);
    expect(sameSystems({ a: ["a"], b: ["b"] })).toBe(false);
  });
});
