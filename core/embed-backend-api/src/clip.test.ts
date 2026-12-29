import { describe, expect, it } from "bun:test";
import { clipLabel } from "./clip";

describe("clipLabel", () => {
  it("keeps a text that fits and shortens a longer one to the limit", () => {
    expect(clipLabel({ text: "x".repeat(200) })).toBe("x".repeat(200));
    expect(clipLabel({ text: "x".repeat(201) })).toBe(`${"x".repeat(197)}...`);
    expect(clipLabel({ text: "ab cdef", max: 6 })).toBe("ab...");
  });
});
