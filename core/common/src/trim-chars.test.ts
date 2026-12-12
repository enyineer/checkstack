import { describe, expect, it } from "bun:test";
import { trimChars, trimCharsEnd, trimCharsStart } from "./trim-chars";

const SAMPLES = [
  "",
  "=",
  "==",
  "a",
  "a=",
  "a==",
  "=a=",
  "==a==b==",
  "-a-b-",
  "--",
  "x.,!?",
  "...a...",
  "a\uFFFD\uFFFD",
  "\uFFFDa",
];

describe("trimCharsEnd", () => {
  it("matches the regex it replaces", () => {
    for (const input of SAMPLES) {
      expect(trimCharsEnd({ value: input, chars: "=" })).toBe(input.replace(/=+$/, ""));
      expect(trimCharsEnd({ value: input, chars: ".,!?;:" })).toBe(
        input.replace(/[.,!?;:]+$/, ""),
      );
      expect(trimCharsEnd({ value: input, chars: "\uFFFD" })).toBe(
        input.replace(/\uFFFD+$/u, ""),
      );
    }
  });

  it("is linear on a long run that does not end the string", () => {
    const input = `${"=".repeat(200_000)}a`;
    const start = performance.now();
    expect(trimCharsEnd({ value: input, chars: "=" })).toBe(input);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("trimCharsStart", () => {
  it("matches the regex it replaces", () => {
    for (const input of SAMPLES) {
      expect(trimCharsStart({ value: input, chars: "=" })).toBe(input.replace(/^=+/, ""));
    }
  });
});

describe("trimChars", () => {
  it("matches the regex it replaces", () => {
    for (const input of SAMPLES) {
      expect(trimChars({ value: input, chars: "-" })).toBe(input.replaceAll(/^-+|-+$/g, ""));
      expect(trimChars({ value: input, chars: "=" })).toBe(input.replaceAll(/^=+|=+$/g, ""));
    }
  });

  it("is linear on long inner runs", () => {
    const input = `a${"-".repeat(200_000)}a`;
    const start = performance.now();
    expect(trimChars({ value: input, chars: "-" })).toBe(input);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
