import { describe, expect, it } from "bun:test";
import { trimTrailingSlashes } from "./trim-slashes";

describe("trimTrailingSlashes", () => {
  it("removes every trailing slash", () => {
    expect(trimTrailingSlashes("https://a.test///")).toBe("https://a.test");
    expect(trimTrailingSlashes("/systems/")).toBe("/systems");
  });

  it("keeps a string without trailing slashes", () => {
    expect(trimTrailingSlashes("https://a.test/x")).toBe("https://a.test/x");
    expect(trimTrailingSlashes("")).toBe("");
  });

  it("returns an empty string for only slashes", () => {
    expect(trimTrailingSlashes("///")).toBe("");
  });

  it("matches the regex it replaces", () => {
    for (const input of ["a/", "//a//", "a/b", "/", "x//y///", "a"]) {
      expect(trimTrailingSlashes(input)).toBe(input.replace(/\/+$/, ""));
    }
  });

  it("is linear on many slashes before a final character", () => {
    const input = `${"/".repeat(200_000)}x`;
    const start = performance.now();
    expect(trimTrailingSlashes(input)).toBe(input);
    expect(performance.now() - start).toBeLessThan(50);
  });
});
