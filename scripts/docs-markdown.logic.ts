/**
 * Reads the fenced code blocks of the docs pages the way CommonMark does, so
 * the docs guards agree on what is code and what is prose.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

export const DOCS_CONTENT = path.resolve(import.meta.dir, "../docs/src/content/docs");

/** Generated from another repository at build time, never edited here. */
const GENERATED_PAGES = "developer-guide/integrations/backstage-plugin/";

export interface DocsFile {
  /** Relative to `docs/src/content/docs`. */
  file: string;
  source: string;
}

/** Every page that is written in this repository. */
export function readDocsPages(): DocsFile[] {
  return [...new Glob("**/*.{md,mdx}").scanSync({ cwd: DOCS_CONTENT })]
    .filter((file) => !file.startsWith(GENERATED_PAGES))
    .toSorted()
    .map((file) => ({ file, source: readFileSync(path.join(DOCS_CONTENT, file), "utf8") }));
}

export interface CodeBlock {
  /** Line of the opening fence, counted from 1. */
  line: number;
  /** First word after the fence (`ts`, `yaml`), or an empty string. */
  language: string;
  /** The rest of the opening line (`partial`, `title="..."`). */
  meta: string;
  code: string;
}

export interface FenceProblem {
  line: number;
  problem: string;
}

/** The fence of a line, also inside a quote or a list item. */
function readFence(
  text: string,
): { prefix: string; marker: string; info: string } | undefined {
  const start = text.search(/`{3}|~{3}/);
  if (start === -1) return;
  const prefix = text.slice(0, start);
  if (!/^(?:[-*]|\d+\.)?$/.test(prefix.replaceAll(/[\s>]/g, ""))) return;
  const character = text[start];
  let end = start;
  while (text[end] === character) end++;
  return { prefix, marker: text.slice(start, end), info: text.slice(end) };
}

/**
 * The code blocks of a page and what is wrong with its fences:
 *
 * - a fence without a language, which renders without highlighting and tells
 *   the reader nothing about what the text is;
 * - a closing fence with text after it, which does NOT close the block: every
 *   heading and paragraph up to the next fence renders as code;
 * - a block that is never closed.
 */
export function readCodeBlocks({ source }: { source: string }): {
  blocks: CodeBlock[];
  problems: FenceProblem[];
} {
  const blocks: CodeBlock[] = [];
  const problems: FenceProblem[] = [];
  let open:
    | { line: number; marker: string; indent: number; info: string; code: string[] }
    | undefined;
  for (const [index, text] of source.split("\n").entries()) {
    const line = index + 1;
    const match = readFence(text);
    if (!open) {
      if (!match) continue;
      const { prefix, marker, info } = match;
      // An info string of a backtick fence cannot contain a backtick: that is inline code.
      if (marker.startsWith("`") && info.includes("`")) continue;
      open = { line, marker, indent: prefix.length, info: info.trim(), code: [] };
      if (open.info === "") {
        problems.push({ line, problem: "code fence without a language (use `text` for plain text)" });
      }
      continue;
    }
    if (match && match.marker[0] === open.marker[0] && match.marker.length >= open.marker.length) {
      if (match.info.trim() === "") {
        const [language = "", ...meta] = open.info.split(/\s+/);
        const { indent } = open;
        blocks.push({
          line: open.line,
          language,
          meta: meta.join(" "),
          code: open.code
            .map((codeLine) =>
              /^[\s>]*$/.test(codeLine.slice(0, indent)) ? codeLine.slice(indent) : codeLine,
            )
            .join("\n"),
        });
        open = undefined;
        continue;
      }
      problems.push({
        line,
        problem: `this fence does not close the block opened on line ${open.line}, because text follows it`,
      });
    }
    open.code.push(text);
  }
  if (open) problems.push({ line: open.line, problem: "code block is never closed" });
  return { blocks, problems };
}
