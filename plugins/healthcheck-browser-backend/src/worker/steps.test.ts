import { describe, expect, it } from "bun:test";
import { passesWithoutElement } from "./steps";

describe("passesWithoutElement", () => {
  const holds = (matcher: string, negate = false, expected?: number) =>
    passesWithoutElement({ matcher, negate, expected });

  it("holds for what is true of an element that is not there", () => {
    expect(holds("toBeHidden")).toBe(true);
    expect(holds("toBeVisible", true)).toBe(true);
    expect(holds("toHaveCount", false, 0)).toBe(true);
    expect(holds("toHaveCount", true, 3)).toBe(true);
  });

  it("needs the element otherwise", () => {
    expect(holds("toBeVisible")).toBe(false);
    expect(holds("toBeHidden", true)).toBe(false);
    expect(holds("toHaveCount", false, 3)).toBe(false);
    expect(holds("toHaveCount", true, 0)).toBe(false);
    expect(holds("toHaveText", true)).toBe(false);
  });
});
