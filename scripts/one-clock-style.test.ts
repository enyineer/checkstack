import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: one clock style per page. The banner shows the viewer's own clock
 * (12-hour in en-US, 24-hour elsewhere), so on-call and maintenance screens
 * must not force a 24-hour clock of their own ("3:37 PM" next to "16:00" on
 * one hub page). They format times with the viewer's locale, never with
 * `hourCycle: "h23"`, `hour12: false` or a date-fns `HH:mm` pattern.
 *
 * The persisted-time parsers in `oncall-common` (which need a fixed cycle to
 * read a wall-clock time back) are not display code and are out of scope.
 */
const ROOT = join(import.meta.dir, "..");
const GLOBS = [
  "core/oncall-frontend/src/**/*.{ts,tsx}",
  "core/maintenance-frontend/src/**/*.{ts,tsx}",
  "core/catalog-frontend/src/**/*.{ts,tsx}",
];
const FORCED_24H = /hourCycle:\s*"h23"|hour12:\s*false|"[^"]*\bHH:mm\b[^"]*"/;

describe("one clock style", () => {
  test("on-call, maintenance and catalog screens never force a 24-hour clock", async () => {
    const offenders: string[] = [];
    for (const pattern of GLOBS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/node_modules|\.(?:test|stories)\.tsx?$/.test(file)) continue;
        const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
        lines.forEach((line, index) => {
          if (FORCED_24H.test(line)) offenders.push(`${file}:${index + 1}`);
        });
      }
    }
    expect(offenders).toEqual([]);
  });
});
