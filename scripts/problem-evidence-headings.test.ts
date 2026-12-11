import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a problem evidence renderer (`defineProblemEvidenceRenderer`) does not
 * repeat the column heading the problem page already shows above it. The page
 * frames each column itself ("When it opened", "Now", "When it closed"); a
 * renderer that also printed "When it opened" produced the heading twice, one
 * card nested in another (the health-check renderer did, found in the 1.0
 * browser verification). Only `@checkstack/problems-frontend` may use the
 * headings.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*-frontend/src/**/*.{ts,tsx}", "plugins/*-frontend/src/**/*.{ts,tsx}"];
const PAGE_HEADINGS = ["When it opened", "When it closed", "When it recovered"];

/** Files of one frontend that take part in rendering problem evidence. */
function isEvidenceFile({ file, source }: { file: string; source: string }): boolean {
  return (
    source.includes("defineProblemEvidenceRenderer") ||
    source.includes("ProblemEvidenceRendererProps") ||
    /problem-evidence/i.test(file) ||
    /\/problems\//.test(file)
  );
}

describe("problem evidence renderers", () => {
  test("never repeat the problem page's column headings", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (file.startsWith("core/problems-frontend/")) continue;
        if (/\.(?:test|stories)\.tsx?$/.test(file)) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        if (!isEvidenceFile({ file, source })) continue;
        for (const heading of PAGE_HEADINGS) {
          if (source.includes(heading)) {
            offenders.push(`${file}: "${heading}" (the problem page already heads the column)`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
