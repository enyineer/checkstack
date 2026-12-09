import { describe, expect, it } from "bun:test";
import { sectionAccess } from "./sectionAccess";

describe("sectionAccess", () => {
  it("waits while the access verdict loads, whatever it will be", () => {
    expect(sectionAccess({ allowed: false, loading: true })).toBe("checking");
    expect(sectionAccess({ allowed: true, loading: true })).toBe("checking");
  });

  it("hides the whole section from a visitor without the rule", () => {
    expect(sectionAccess({ allowed: false, loading: false })).toBe("hidden");
  });

  it("shows the section to a visitor holding the rule", () => {
    expect(sectionAccess({ allowed: true, loading: false })).toBe("shown");
  });
});
