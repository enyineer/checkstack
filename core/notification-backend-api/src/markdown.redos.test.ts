import { describe, expect, it } from "bun:test";
import { markdownToHtml, markdownToPlainText } from "./markdown";

/**
 * Pins the behavior of the markdown converters' regexes rewritten to avoid
 * polynomial backtracking (CodeQL js/polynomial-redos), and that each stays
 * fast on hostile input.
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

describe("markdownToPlainText tag stripping", () => {
  // The previous implementation, with the regex tag stripper.
  const original = (markdown: string): string => {
    let text = markdownToHtml({ markdown })
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", '"')
      .replaceAll("&#39;", "'")
      .replaceAll("&nbsp;", " ")
      .replaceAll("&amp;", "&");
    let previous: string;
    do {
      previous = text;
      text = text.replaceAll(/<[^>]*>/g, "");
    } while (text !== previous);
    return text.replaceAll(/\n\s*\n/g, "\n").trim();
  };

  it("matches the regex it replaces", () => {
    const inputs = [
      "a <b>bold</b> c",
      "x &lt;scr&lt;script&gt;ipt&gt; y",
      "1 < 2 > 0",
      "**bold** and [link](https://x.test)",
      ...randomTexts({
        alphabet: ["<", ">", "&lt;", "&gt;", "a", " ", "\n"],
        count: 3000,
      }),
    ];
    for (const markdown of inputs) {
      expect(markdownToPlainText({ markdown })).toBe(original(markdown));
    }
  });

  it("is fast on many unclosed angle brackets", () => {
    expectFast(() => markdownToPlainText({ markdown: "&lt;".repeat(30_000) }));
  });
});
