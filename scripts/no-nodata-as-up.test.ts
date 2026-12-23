import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a missing status is never defaulted to Up / healthy.
 *
 * Home counted every system with no health check as "Up" (scope size minus the
 * systems with problems). The platform's one status model says `nodata` is
 * never a false `up` (`resolveSystemStatus`; Home's `healthy.noData` counts the
 * unmeasured systems apart). The commonest way the bug is written is a default
 * of `?? "up"` / `?? "healthy"` / `|| "up"` on an absent status, so this bans
 * that shape across the sources. A deliberate default goes on the allowlist
 * with its reason.
 */

const ROOT = join(import.meta.dir, "..");
const SOURCES = [
  "core/*/src/**/*.{ts,tsx}",
  "plugins/*/src/**/*.{ts,tsx}",
];
// Also `operational` (the dependency map's own vocabulary) and a status
// variable initialized to up (`let selfStatus = "operational"`, which the
// dependency map used until every system without a health check read "Up").
const DEFAULT_TO_UP =
  /(?:\?\?|\|\|)\s*"(?:up|healthy|operational)"|let\s+\w*[sS]tatus\w*(?::[^=]+)?=\s*"(?:up|healthy|operational)"/;

/** `file:line` -> why a default to healthy is right there. */
const ALLOWED: Record<string, string> = {
  "core/healthcheck-backend/src/service.ts":
    "getHealthState: an unknown CHECK id inside an automation's state evaluator is 'no signal', not a total",
};

describe("no missing status defaults to Up", () => {
  test("the pattern catches the dependency map's old default", () => {
    expect(
      DEFAULT_TO_UP.test(
        'let selfStatus: "operational" | "down" = "operational";',
      ),
    ).toBe(true);
    expect(DEFAULT_TO_UP.test('const s = data.status ?? "operational";')).toBe(
      true,
    );
    expect(DEFAULT_TO_UP.test('const s = data.status ?? "nodata";')).toBe(false);
  });

  test("no source defaults an absent status to up or healthy", async () => {
    const offenders: string[] = [];
    let scanned = 0;
    for (const pattern of SOURCES) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories|it\.test)\.tsx?$/.test(file)) continue;
        if (/\/(?:tsbuild|\.tsbuild|node_modules|generated|testing|test-support)\//.test(file)) continue;
        if (file.startsWith("core/screenshots/") || file.startsWith("core/e2e/")) continue;
        if (ALLOWED[file] !== undefined) continue;
        scanned++;
        const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
        for (const [index, line] of lines.entries()) {
          if (DEFAULT_TO_UP.test(line)) offenders.push(`${file}:${index + 1}`);
        }
      }
    }
    expect(scanned).toBeGreaterThan(500);
    expect(offenders).toEqual([]);
  });
});
