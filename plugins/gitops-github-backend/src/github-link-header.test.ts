import { describe, expect, it } from "bun:test";
import { parseNextPageUrl } from "./github-scraper";
/**
 * Pins the behavior of regexes rewritten to avoid polynomial backtracking
 * (CodeQL js/polynomial-redos), and that each stays fast on hostile input.
 */

function expectFast(run: () => void): void {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(1000);
}

function randomTexts({
  alphabet,
  count,
}: {
  alphabet: string[];
  count: number;
}): string[] {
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

describe("parseNextPageUrl", () => {
  const ORIGINAL = /<([^>]+)>;\s*rel="next"/;

  it("finds the next page like the regex it replaces", () => {
    const inputs = [
      '<https://api.github.com/x?page=2>; rel="next", <https://api.github.com/x?page=5>; rel="last"',
      '<https://a/1>; rel="prev", <https://a/3>;  rel="next"',
      '<https://a/1>; rel="last"',
      '<<x>; rel="next"',
      '<>; rel="next", <y>;rel="next"',
      ...randomTexts({
        alphabet: ["<", ">", ";", " ", 'rel="next"', "a", ","],
        count: 30_000,
      }),
    ];
    for (const header of inputs) {
      expect(parseNextPageUrl(header)).toBe(ORIGINAL.exec(header)?.[1]);
    }
    expect(parseNextPageUrl(null)).toBeUndefined();
  });

  it("is linear on a hostile header", () => {
    expectFast(() => parseNextPageUrl("<".repeat(100_000)));
    expectFast(() => parseNextPageUrl("<a>;".repeat(30_000)));
  });
});
