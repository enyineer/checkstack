import { describe, expect, it } from "bun:test";
import { badgeQueryEnabled } from "./system-badge-gates.logic";

describe("badgeQueryEnabled", () => {
  it("fires only with systems and an allowed verdict", () => {
    expect(badgeQueryEnabled({ hasSystems: true, allowed: true })).toBe(true);
  });
  it("never fires for a denied caller", () => {
    expect(badgeQueryEnabled({ hasSystems: true, allowed: false })).toBe(false);
  });
  it("does not fire with nothing to look up", () => {
    expect(badgeQueryEnabled({ hasSystems: false, allowed: true })).toBe(false);
  });
});
