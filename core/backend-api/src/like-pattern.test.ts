import { describe, expect, it } from "bun:test";
import { containsPattern, escapeLikePattern, prefixPattern } from "./like-pattern";

describe("LIKE patterns", () => {
  it("escapes the wildcards and the escape character", () => {
    expect(escapeLikePattern(String.raw`a_b%c\d`)).toBe(String.raw`a\_b\%c\\d`);
  });
  it("builds contains and prefix patterns", () => {
    expect(containsPattern("50%")).toBe(String.raw`%50\%%`);
    expect(prefixPattern("tips.tour")).toBe("tips.tour%");
    expect(prefixPattern("a_b.")).toBe(String.raw`a\_b.%`);
  });
});
