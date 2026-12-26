import { describe, expect, it } from "bun:test";
import { slugify } from "./slugify";
/**
 * Pins the behavior of regexes rewritten to avoid polynomial backtracking
 * (CodeQL js/polynomial-redos), and that each stays fast on hostile input.
 */

function expectFast(run: () => void): void {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(1000);
}

function randomTexts({ alphabet, count }: { alphabet: string[]; count: number }): string[] {
  const out: string[] = [];
  let state = 53;
  const next = (): number => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state >>> 8;
  };
  for (let n = 0; n < count; n++) {
    let text = "";
    const length = next() % 12;
    for (let i = 0; i < length; i++) text += alphabet[next() % alphabet.length];
    out.push(text);
  }
  return out;
}

describe("slugify", () => {
  const original = (value: string): string =>
    value
      .toLowerCase()
      .trim()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "");

  it("matches the regexes it replaces", () => {
    const inputs = randomTexts({ alphabet: ["a", "B", "-", " ", "!", "1"], count: 20_000 });
    for (const value of inputs) expect(slugify(value)).toBe(original(value));
  });

  it("is fast on a long title", () => {
    expectFast(() => slugify(`a${"!".repeat(100_000)}b`));
  });
});
