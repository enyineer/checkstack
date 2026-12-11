import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a check item's "could not complete" error is read and graded in ONE
 * place, `@checkstack/healthcheck-common`'s `check-item-grade.ts`
 * (`collectorErrorOf`, `gradeCheckItem`, `COLLECTOR_ERROR_KEY`). The editor's
 * "Test now" once re-graded a sample with its rules only and ignored the
 * item's error, so a script that returned `success: false` (or did not
 * compile) showed "Passed" while every real run failed (final UX critique H1).
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];
const OWNER = "core/healthcheck-common/src/check-item-grade.ts";
/** SQL cannot import a constant: the jsonb key is spelled in the query. */
const ALLOWED = new Set([OWNER, "core/healthcheck-backend/src/run-verdict-filters.ts"]);
const RAW_KEY = /\._collectorError\b|\b_collectorError\s*:|["'`]_collectorError["'`]/;

function isComment(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*");
}

describe("check item grading has one source", () => {
  test("no code reads or writes the collector error key by hand", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.test\.tsx?$/.test(file) || ALLOWED.has(file)) continue;
        const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
        lines.forEach((line, index) => {
          if (!isComment(line) && RAW_KEY.test(line)) offenders.push(`${file}:${index + 1}: ${line.trim()}`);
        });
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the run executor, satellite ingest and Test now all grade through gradeCheckItem", () => {
    for (const file of [
      "core/healthcheck-backend/src/core-collection-hooks.ts",
      "core/healthcheck-backend/src/satellite-grading.ts",
      "core/healthcheck-frontend/src/components/editor/live-test.logic.ts",
    ]) {
      expect({ file, grades: readFileSync(join(ROOT, file), "utf8").includes("gradeCheckItem(") }).toEqual({
        file,
        grades: true,
      });
    }
  });

  test("the guard catches the original reads", () => {
    expect(RAW_KEY.test("const collectorError = data._collectorError as string;")).toBe(true);
    expect(RAW_KEY.test("_collectorError: collectorResult.error,")).toBe(true);
    expect(RAW_KEY.test('stored["_collectorError"]')).toBe(true);
    expect(RAW_KEY.test("collectorErrorOf(stored)")).toBe(false);
  });
});
