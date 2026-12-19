import { describe, expect, it } from "bun:test";
import { parsePlainFiniteNumber } from "./flush";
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

describe("parsePlainFiniteNumber", () => {
  const ORIGINAL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

  it("accepts exactly what the regex it replaces accepts", () => {
    const inputs = [
      "1",
      "-1.5",
      "+.5",
      "1.",
      "1e10",
      "1.5E-3",
      ".",
      "1..2",
      "0x10",
      "NaN",
      "12ms",
      ...randomTexts({ alphabet: ["1", "0", ".", "e", "-", "+", "x"], count: 30_000 }),
    ];
    for (const value of inputs) {
      const expected = ORIGINAL.test(value.trim()) ? Number.parseFloat(value.trim()) : null;
      expect(parsePlainFiniteNumber(value)).toBe(
        expected !== null && Number.isFinite(expected) ? expected : null,
      );
    }
  });

  it("is fast on a long digit run", () => {
    expectFast(() => parsePlainFiniteNumber(`${"1".repeat(100_000)}x`));
  });
});
