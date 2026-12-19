import { describe, expect, it } from "bun:test";
import { markdownToTelegramHtml, replaceBulletMarkers, replaceFencedCode } from "./message";

// The regexes the linear scanners replace; kept here as the oracle.
const FENCE = /```[^\n`]*\n?([\s\S]*?)```/g;
const BULLET = /^\s*[-*+]\s+/gm;
const HEADING_OLD = /^#{1,6}\s+(.+)$/gm;
const HEADING_NEW = /^#{1,6}\s+(?:(\S.*)|([^\S\n\r\u2028\u2029])(?=[\n\r\u2028\u2029]*(?![\s\S])))$/gm;

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d_2b_79_f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

function randomTexts({ alphabet, count, seed }: { alphabet: string[]; count: number; seed: number }): string[] {
  const next = random(seed);
  return Array.from({ length: count }, () => {
    let text = "";
    const length = next() % 12;
    for (let i = 0; i < length; i++) text += alphabet[next() % alphabet.length];
    return text;
  });
}

function expectLinear(run: () => void): void {
  const start = performance.now();
  run();
  expect(performance.now() - start).toBeLessThan(1000);
}

describe("replaceFencedCode", () => {
  it("matches the regex it replaces", () => {
    const inputs = [
      "```js\nconst a = 1;\n```",
      "before ```x``` after ```y\nz```",
      "``````",
      "````a```",
      "```open only",
      "``` a ` b```",
      ...randomTexts({ alphabet: ["`", "``", "```", "a", "\n", " "], count: 20_000, seed: 3 }),
    ];
    for (const text of inputs) {
      expect(replaceFencedCode({ text, replace: (code) => `[${code}]` })).toBe(
        text.replaceAll(FENCE, (_m, code: string) => `[${code}]`),
      );
    }
  });

  it("is linear on many unclosed fences", () => {
    expectLinear(() => replaceFencedCode({ text: "```a".repeat(30_000), replace: () => "" }));
  });
});

describe("replaceBulletMarkers", () => {
  it("matches the regex it replaces", () => {
    const inputs = [
      "- a\n- b",
      "Intro\n\n- a\n  * b\n+ c",
      "-a\n-\tb",
      "a - b",
      " \r\n- x",
      ...randomTexts({ alphabet: ["-", "*", "+", " ", "\t", "\n", "\r", "a", "\u2028"], count: 50_000, seed: 5 }),
    ];
    for (const text of inputs) {
      expect(replaceBulletMarkers({ text })).toBe(text.replaceAll(BULLET, "• "));
    }
  });

  it("is linear on long runs of blank lines", () => {
    expectLinear(() => replaceBulletMarkers({ text: `${"\n".repeat(100_000)}x` }));
    expectLinear(() => replaceBulletMarkers({ text: `${" \n".repeat(50_000)}x` }));
  });
});

describe("heading conversion", () => {
  it("matches the regex it replaces", () => {
    const inputs = [
      "# Title",
      "## Sub title\ntext",
      "#\nnext line",
      "####### seven",
      "# ",
      "# \n",
      "#  \t",
      "# \n \n",
      ...randomTexts({ alphabet: ["#", " ", "\t", "\n", "\r", "a", "\u2028"], count: 50_000, seed: 9 }),
    ];
    for (const text of inputs) {
      expect(
        text.replaceAll(
          HEADING_NEW,
          (_m, heading: string | undefined, blank: string | undefined) =>
            `<b>${heading ?? blank ?? ""}</b>`,
        ),
      ).toBe(text.replaceAll(HEADING_OLD, "<b>$1</b>"));
    }
  });
});

describe("markdownToTelegramHtml on adversarial input", () => {
  it("stays linear", () => {
    for (const markdown of [
      "[".repeat(100_000),
      "```".repeat(30_000),
      `#${" ".repeat(100_000)}`,
      `${"\n".repeat(100_000)}x`,
      `- ${" ".repeat(100_000)}`,
    ]) {
      expectLinear(() => markdownToTelegramHtml({ markdown }));
    }
  });
});
