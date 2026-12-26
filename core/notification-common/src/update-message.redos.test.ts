import { describe, expect, it } from "bun:test";
import { sanitizeUpdateMessage } from "./update-message";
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

describe("sanitizeUpdateMessage trailing whitespace", () => {
  it("drops trailing spaces and tabs on every line", () => {
    expect(sanitizeUpdateMessage("a  \nb\t \n c ")).toBe("a\nb\n c");
  });

  it("matches the regex it replaces on the line-trim step", () => {
    const inputs = randomTexts({ alphabet: [" ", "\t", "\n", "a", "\u2028"], count: 30_000 });
    for (const text of inputs) {
      expect(
        text.replaceAll(/[^\n\r\u2028\u2029]+/gu, (line) => line.replace(/[ \t]*$/u, "")),
      ).toBe(text.replaceAll(/[ \t]+$/gmu, ""));
    }
  });

  it("is fast on a long run of spaces", () => {
    expectFast(() => sanitizeUpdateMessage(`a${" ".repeat(100_000)}b`));
  });
});
