import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * Guard (L6 of the final architecture critique): the project rules must not
 * point at files that moved. `.claude/rules/ai-parity.md` sent readers to
 * `scripts/check-ai-surface.logic.ts` for a list that lives in
 * `scripts/check-ai-surface.ts`.
 *
 * Every backticked repo path in `.claude/rules/*.md` (`scripts/...`, `core/...`,
 * `plugins/...`, `docs/...`, `api-snapshots/...`) must exist. Glob patterns and
 * placeholders (`<plugin>`, `*`, `foo`) are skipped.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const RULES_DIR = path.join(ROOT, ".claude/rules");
const REPO_PATH = /`((?:scripts|core|plugins|docs|api-snapshots)\/[^`\s]+)`/g;

export function referencedPaths(markdown: string): string[] {
  const found: string[] = [];
  for (const match of markdown.matchAll(REPO_PATH)) {
    const reference = (match[1] ?? "").replace(/[#:].*$/, "");
    if (/[<>*{}]|\bfoo\b|\.\.\./.test(reference)) continue;
    found.push(reference);
  }
  return found;
}

describe("referencedPaths", () => {
  it("collects concrete repo paths and skips patterns", () => {
    expect(
      referencedPaths(
        "See `scripts/a.ts:12`, `core/<plugin>-common/src/x.ts`, `plugins/*/src` and `docs/b.md#c`.",
      ),
    ).toEqual(["scripts/a.ts", "docs/b.md"]);
  });
});

describe("project rules reference real files", () => {
  it("every concrete path in .claude/rules exists", () => {
    const missing: string[] = [];
    for (const file of readdirSync(RULES_DIR).filter((name) => name.endsWith(".md"))) {
      const markdown = readFileSync(path.join(RULES_DIR, file), "utf8");
      for (const reference of referencedPaths(markdown)) {
        if (!existsSync(path.join(ROOT, reference))) missing.push(`${file}: ${reference}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
