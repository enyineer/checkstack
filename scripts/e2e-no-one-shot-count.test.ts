import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * `expect(await locator.count())` reads the page ONCE, so it races content
 * that is still rendering (the browser-image E2E counted 4 of 5 screenshots
 * because the strip was still filling in). Use a retrying assertion instead:
 * `await expect(locator).toHaveCount(n)` or
 * `await expect.poll(() => locator.count()).toBeGreaterThan(n)`.
 */
const ONE_SHOT_COUNT = /expect\(\s*await\s[^;]*?\.count\(\)\s*\)/;

export function findOneShotCounts({ source }: { source: string }): number[] {
  return source
    .split("\n")
    .flatMap((line, index) => (ONE_SHOT_COUNT.test(line) ? [index + 1] : []));
}

describe("findOneShotCounts", () => {
  test("flags a one-shot count and accepts retrying forms", () => {
    const source = [
      'expect(await page.locator("img").count()).toBe(5);',
      'await expect(page.locator("img")).toHaveCount(5);',
      "await expect.poll(() => page.locator(\"img\").count()).toBeGreaterThan(0);",
    ].join("\n");
    expect(findOneShotCounts({ source })).toEqual([1]);
  });
});

describe("e2e count assertions", () => {
  test("no E2E test asserts on a one-shot locator count", async () => {
    const root = join(import.meta.dir, "..");
    const findings: string[] = [];
    for (const pattern of ["core/e2e/**/*.ts"]) {
      for await (const file of new Glob(pattern).scan({ cwd: root })) {
        if (file.includes("node_modules")) continue;
        const source = readFileSync(join(root, file), "utf8");
        for (const line of findOneShotCounts({ source })) findings.push(`${file}:${line}`);
      }
    }
    expect(findings).toEqual([]);
  });
});
