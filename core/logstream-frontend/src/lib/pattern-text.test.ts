import { describe, expect, it } from "bun:test";
import { patternText } from "./pattern-text";

describe("patternText", () => {
  it("replaces every wildcard slot and keeps the fixed words", () => {
    expect(patternText({ template: "user <*> logged in from <*>" })).toBe(
      "user \u00B7\u00B7\u00B7 logged in from \u00B7\u00B7\u00B7",
    );
  });

  it("leaves a template without slots as it is", () => {
    expect(patternText({ template: "service started" })).toBe("service started");
  });
});
