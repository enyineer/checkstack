import { describe, expect, it } from "bun:test";
import { normaliseUserScript } from "./esm-script-runner";
import { markdownToHtml, markdownToPlainText, markdownToSlackMrkdwn } from "./markdown";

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

describe("markdownToSlackMrkdwn links", () => {
  const original = (markdown: string): string =>
    markdown
      .replaceAll(/~~(.+?)~~/g, "~$1~")
      .replaceAll(/\[([^\]]+)\]\(([^)]+)\)/g, "<$2|$1>")
      .replaceAll(/\*\*(.+?)\*\*/g, "*$1*")
      .replaceAll(/__(.+?)__/g, "*$1*");

  it("matches the regex it replaces", () => {
    const inputs = [
      "see [docs](https://x.test)",
      "[a[b](u) and [c](d)",
      ...randomTexts({ alphabet: ["[", "]", "(", ")", "a", " ", "**"], count: 20_000 }),
    ];
    for (const markdown of inputs) {
      expect(markdownToSlackMrkdwn(markdown)).toBe(original(markdown));
    }
  });

  it("is fast on many unclosed brackets", () => {
    expectFast(() => markdownToSlackMrkdwn("[".repeat(100_000)));
  });
});

describe("markdownToPlainText tag stripping", () => {
  // The previous implementation, with the regex tag stripper.
  const original = (markdown: string): string => {
    let text = markdownToHtml(markdown)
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
      ...randomTexts({ alphabet: ["<", ">", "&lt;", "&gt;", "a", " ", "\n"], count: 3000 }),
    ];
    for (const markdown of inputs) {
      expect(markdownToPlainText(markdown)).toBe(original(markdown));
    }
  });

  it("is fast on many unclosed angle brackets", () => {
    expectFast(() => markdownToPlainText("&lt;".repeat(30_000)));
  });
});
