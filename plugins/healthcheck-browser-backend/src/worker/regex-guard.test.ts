import { describe, expect, it } from "bun:test";
import { assessRegex, boundPatternInput, testPattern } from "./regex-guard";
import { MAX_PATTERN_INPUT_CHARS } from "./constants";

describe("assessRegex", () => {
  it.each([
    "^https://app\\.example\\.com/dashboard",
    "\\/dashboard(\\?.*)?$",
    "Welcome back, \\w+",
    "^(?:https?://)?[a-z]+\\.example\\.com/(login|logout)$",
    "order #\\d{4,8}",
    "(foo|bar)+",
    "[a-z]+@[a-z]+\\.com",
    "(ab)+c",
    "^\\d+-\\d+$",
  ])("accepts %s", (source) => {
    expect(assessRegex({ source })).toEqual({ safe: true });
  });

  it.each([
    ["(a+)+$", /nested|repeat/i],
    ["(a*)*b", /nested|repeat/i],
    ["(x+x+)+y", /repeat/i],
    ["(a|a)*$", /alternatives/i],
    ["(\\w|\\d)+$", /alternatives/i],
    ["(.*a){12}", /repeat/i],
    ["\\d+\\d+$", /same characters/i],
    [".*.*=.*", /same characters/i],
    ["(a)\\1", /back-reference/i],
    ["(?<n>a)\\k<n>", /back-reference/i],
  ])("refuses %s", (source, reason) => {
    const verdict = assessRegex({ source });
    expect(verdict.safe).toBe(false);
    if (!verdict.safe) expect(verdict.reason).toMatch(reason);
  });

  it("refuses an invalid pattern", () => {
    expect(assessRegex({ source: "(" }).safe).toBe(false);
  });

  it("a refused pattern really is catastrophic, an accepted one is fast", () => {
    // Regression for the bug class: prove the refused shape blows up so the
    // guard is not refusing harmless patterns for show.
    const evil = "a".repeat(26) + "!";
    const started = performance.now();
    new RegExp("(a+)+$").test(evil);
    const evilMs = performance.now() - started;
    const safeStarted = performance.now();
    new RegExp("a+$").test(evil);
    expect(performance.now() - safeStarted).toBeLessThan(50);
    expect(evilMs).toBeGreaterThan(50);
  });
});

describe("testPattern", () => {
  it("bounds the input so a long text cannot stall a pattern", () => {
    const long = "x".repeat(MAX_PATTERN_INPUT_CHARS * 3);
    expect(boundPatternInput({ text: long }).length).toBe(MAX_PATTERN_INPUT_CHARS);
    const started = performance.now();
    expect(testPattern({ source: "x+y", text: long })).toBe(false);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("ignores the global and sticky flags so repeated tests agree", () => {
    expect(testPattern({ source: "ab", flags: "g", text: "ab" })).toBe(true);
    expect(testPattern({ source: "ab", flags: "g", text: "ab" })).toBe(true);
  });
});
