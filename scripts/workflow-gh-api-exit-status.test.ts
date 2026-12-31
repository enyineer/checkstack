import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * `x="$(gh api ... || true)"` captures GitHub's error body on a 404, so a
 * missing resource looks present (the rc.16 tag step reported the 404 JSON as
 * an existing tag). Branch on gh's exit status instead:
 * `if ! x="$(gh api ...)"; then x=""; fi`.
 */
const CAPTURED_GH_API_OR_TRUE = /\$\(\s*gh api[^)]*\|\|\s*true\s*\)/;

export function findCapturedGhApiOrTrue({ source }: { source: string }): number[] {
  return source
    .split("\n")
    .flatMap((line, index) => (CAPTURED_GH_API_OR_TRUE.test(line) ? [index + 1] : []));
}

describe("findCapturedGhApiOrTrue", () => {
  test("flags a captured gh api with || true and accepts the exit-status form", () => {
    const source = [
      `existing="$(gh api "repos/x/git/ref/tags/t" --jq '.object.sha' 2>/dev/null || true)"`,
      `if ! existing="$(gh api "repos/x/git/ref/tags/t" --jq '.object.sha' 2>/dev/null)"; then`,
    ].join("\n");
    expect(findCapturedGhApiOrTrue({ source })).toEqual([1]);
  });
});

describe("workflow gh api lookups", () => {
  test("no workflow or action swallows a gh api failure into a captured value", async () => {
    const root = join(import.meta.dir, "..");
    const findings: string[] = [];
    for (const pattern of [".github/workflows/*.yml", ".github/actions/**/*.yml", "scripts/**/*.sh"]) {
      for await (const file of new Glob(pattern).scan({ cwd: root, dot: true })) {
        const source = readFileSync(join(root, file), "utf8");
        for (const line of findCapturedGhApiOrTrue({ source })) findings.push(`${file}:${line}`);
      }
    }
    expect(findings).toEqual([]);
  });
});
