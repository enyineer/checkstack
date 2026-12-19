import { describe, expect, it } from "bun:test";
import { normaliseUserScript } from "./esm-script-runner";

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
  let state = 29;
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

describe("normaliseUserScript", () => {
  const ORIGINAL = /^\s*(import\s|export\s)/m;

  it("detects a top-level import/export exactly like the regex it replaces", () => {
    const inputs = [
      "import x from 'y';",
      "  export default 1;",
      "\n\n  import a from 'b'",
      "return 1;",
      "const importer = 1;",
      "// export later\nreturn 1;",
      "x\r\n\texport const a = 1;",
      ...randomTexts({ alphabet: ["import", "export", " ", "\t", "\n", "\r", "x", " "], count: 30_000 }),
    ];
    for (const script of inputs) {
      expect(normaliseUserScript(script) === script).toBe(ORIGINAL.test(script));
    }
  });

  it("is fast on many blank lines", () => {
    expectFast(() => normaliseUserScript(`${"\n".repeat(100_000)}return 1;`));
  });
});
