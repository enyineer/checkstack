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

const ROOT = path.resolve(import.meta.dir, "..");
const CONTENT = path.join(ROOT, "docs/src/content/docs");

const frontmatterSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1).optional(),
});

/** Extract the raw frontmatter block, or undefined when a page has none. */
export function extractFrontmatter({
  source,
}: {
  source: string;
}): string | undefined {
  return /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1];
}

describe("docs frontmatter", () => {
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
