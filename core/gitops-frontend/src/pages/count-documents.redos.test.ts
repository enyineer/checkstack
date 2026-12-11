import { describe, expect, it } from "bun:test";
import { countDocuments } from "./kindRegistry.logic";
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

describe("countDocuments", () => {
  const original = (yaml: string): number =>
    yaml
      .split(/^---\s*$/m)
      .filter((part) => part.replaceAll(/^\s*#.*$/gm, "").trim() !== "").length;

  it("counts like the regex it replaces", () => {
    const inputs = [
      "a: 1\n---\nb: 2\n---\n# only a comment\n",
      "\n\n  # c\n\n",
      "# a\r\nb: 1",
      ...randomTexts({ alphabet: ["#", "a", " ", "\n", "\r", "---\n", "\t"], count: 30_000 }),
    ];
    for (const yaml of inputs) expect(countDocuments({ yaml })).toBe(original(yaml));
  });

  it("is fast on many blank lines", () => {
    expectFast(() => countDocuments({ yaml: `${"\n".repeat(100_000)}x` }));
  });
});
