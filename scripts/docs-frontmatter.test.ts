/**
 * Docs frontmatter guard. Starlight (and `@checkstack/docs build`, and with it
 * the Docker image build) parses each page's frontmatter as YAML. An unquoted
 * `: ` inside a value ("description: Foo: bar") is a YAML error that breaks the
 * whole build, and no other unit test notices. This parses every page with a
 * real YAML parser and checks the keys `.claude/rules/docs-style.md` requires.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";
import { parse } from "yaml";
import { z } from "zod";
import { readCodeBlocks, readDocsPages } from "./docs-markdown.logic";

const ROOT = path.resolve(import.meta.dir, "..");
const CONTENT = path.join(ROOT, "docs/src/content/docs");

const frontmatterSchema = z.object({
  title: z.string().min(1),
  // Shown in search results and in llms.txt. A longer one is cut mid-sentence,
  // and one that ends in an ellipsis was cut before it got here.
  description: z
    .string()
    .min(1)
    .max(160)
    .refine((text) => !/(?:…|\.\.\.)$/.test(text.trim()), "must be a complete sentence"),
});

/** Extract the raw frontmatter block, or undefined when a page has none. */
export function extractFrontmatter({
  source,
}: {
  source: string;
}): string | undefined {
  return /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1];
}

/** Lines with a `# Heading`: Starlight already renders the title as the H1. */
export function bodyHeadingsOne({ source }: { source: string }): number[] {
  const { blocks } = readCodeBlocks({ source });
  const inCode = (line: number) =>
    blocks.some(
      (block) => line > block.line && line <= block.line + block.code.split("\n").length,
    );
  return source
    .split("\n")
    .flatMap((text, index) => (/^# /.test(text) && !inCode(index + 1) ? [index + 1] : []));
}

describe("docs frontmatter", () => {
  it("rejects a missing, long or cut description", () => {
    const accepts = (description?: string) =>
      frontmatterSchema.safeParse({ title: "X", description }).success;
    expect(accepts("Add a cache backend.")).toBe(true);
    expect(accepts()).toBe(false);
    expect(accepts("x".repeat(161))).toBe(false);
    expect(accepts("Plugins only declare intent on th…")).toBe(false);
  });

  it("no page repeats its title as an H1", () => {
    expect(bodyHeadingsOne({ source: "# A\n```bash\n# comment\n```\n## B" })).toEqual([1]);
    const hits = readDocsPages().flatMap(({ file, source }) =>
      bodyHeadingsOne({ source }).map((line) => `${file}:${line}`),
    );
    expect(hits).toEqual([]);
  });

  it("extractFrontmatter and the parser reject an unquoted colon value", () => {
    const bad = "---\ntitle: X\ndescription: Foo: bar\n---\nbody";
    const block = extractFrontmatter({ source: bad });
    expect(block).toBeDefined();
    expect(() => parse(block ?? "")).toThrow();
  });

  const pages = [
    ...new Glob("**/*.{md,mdx}").scanSync({ cwd: CONTENT }),
  ].toSorted();

  it("finds the docs pages", () => {
    expect(pages.length).toBeGreaterThan(50);
  });

  for (const page of pages) {
    it(`${page} has valid YAML frontmatter with a title`, () => {
      const block = extractFrontmatter({
        source: readFileSync(path.join(CONTENT, page), "utf8"),
      });
      expect(block, `${page} has no frontmatter`).toBeDefined();
      let data: unknown;
      try {
        data = parse(block ?? "");
      } catch (error) {
        throw new Error(
          `${page}: invalid YAML frontmatter (quote values containing ": "): ${
            error instanceof Error
              ? error.message.split("\n")[0]
              : String(error)
          }`,
        );
      }
      const result = frontmatterSchema.safeParse(data);
      expect(result.success, `${page}: ${result.error?.message}`).toBe(true);
    });
  }
});
