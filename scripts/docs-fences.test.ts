/**
 * Guard: every code block of the docs opens with a language and really closes.
 *
 * Three pages lost whole sections because text followed the closing fence: the
 * next heading and its paragraphs rendered as code, and were missing from the
 * page index and from the docs index of the AI assistant. No build step fails
 * on that.
 *
 * The same pass finds leftovers that render literally: tags of another site
 * generator (`{% raw %}`) and stray closing tags outside code.
 */
import { describe, expect, it } from "bun:test";
import { readCodeBlocks, readDocsPages } from "./docs-markdown.logic";

/** Lines outside code that show markup of another tool to the reader. */
export function strayMarkup({ source }: { source: string }): number[] {
  const lines = source.split("\n");
  const inCode = new Set<number>();
  for (const block of readCodeBlocks({ source }).blocks) {
    const length = block.code.split("\n").length;
    for (let line = block.line; line <= block.line + length + 1; line++) inCode.add(line);
  }
  return lines.flatMap((text, index) => {
    const line = index + 1;
    if (/\{%-?\s*(?:raw|endraw|include|highlight)\b/.test(text)) return [line];
    if (inCode.has(line)) return [];
    // `</Aside>` and friends are components; a lowercase tag opened on another
    // line is only fine for the HTML elements the pages use.
    return /^<\/(?!(?:details|summary|div|p|table|tr|td|ul|li|a|video|figure|span|br)>)[a-z]\w*>/.test(text)
      ? [line]
      : [];
  });
}

describe("docs code fences", () => {
  it("every block has a language and is closed", () => {
    const hits = readDocsPages().flatMap(({ file, source }) =>
      readCodeBlocks({ source }).problems.map(({ line, problem }) => `${file}:${line} ${problem}`),
    );
    expect(hits).toEqual([]);
  });

  it("no page shows markup of another tool", () => {
    const hits = readDocsPages().flatMap(({ file, source }) =>
      strayMarkup({ source }).map((line) => `${file}:${line}`),
    );
    expect(hits).toEqual([]);
  });

  it("recognizes the patterns", () => {
    const read = (...lines: string[]) => readCodeBlocks({ source: lines.join("\n") });
    expect(read("```ts", "a", "```", "text").problems).toEqual([]);
    expect(read("```ts partial", "a", "  b", "```").blocks).toEqual([
      { line: 1, language: "ts", meta: "partial", code: "a\n  b" },
    ]);
    // An indented block (in a list) loses the indentation of its fence only.
    expect(read("1. Step", "   ```yaml", "   a:", "     b: 1", "   ```").blocks[0]?.code).toBe(
      "a:\n  b: 1",
    );
    // A longer fence shows a shorter one as text.
    expect(read("````md", "```ts", "x", "```", "````").problems).toEqual([]);
    expect(read("```", "a", "```").problems.map((p) => p.line)).toEqual([1]);
    expect(read("```ts", "a", "``` Header actions", "## Lost", "```").problems).toEqual([
      { line: 3, problem: expect.stringContaining("does not close the block opened on line 1") },
    ]);
    expect(read("```ts", "a").problems).toEqual([{ line: 1, problem: "code block is never closed" }]);
    expect(strayMarkup({ source: "text\n</content>\n```md\n</content>\n```\n{% raw %}" })).toEqual([
      2, 6,
    ]);
  });
});
