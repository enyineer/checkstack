import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { findBuiltinIdBranches } from "./check-builtin-id-branches.logic.ts";

/**
 * Guard 4 (critic-3 section 5): no frontend code branches over a plugin
 * registry's built-in ids (`switch`/`case`/`===`/`!==` over
 * `BUILTIN_*_IDS.*`) to choose a part's default config, its editor or its
 * behaviour. Defaults come from the part's schema (`schema.parse({})`, served
 * as `defaultConfig`), editors from the schema plus contributed editor slots,
 * differences in behaviour from metadata the part declares. Strict: zero
 * findings, no baseline.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
];

describe("frontend built-in id branches", () => {
  test("no frontend switches or compares over registry built-in ids", async () => {
    const findings: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx?$/.test(file)) continue;
        for (const finding of findBuiltinIdBranches({
          source: readFileSync(join(ROOT, file), "utf8"),
        })) {
          findings.push(
            `${file}:${finding.line}: ${finding.kind} over a built-in id (${finding.text}). Derive it from the part's schema or declared metadata instead.`,
          );
        }
      }
    }
    expect(findings.toSorted()).toEqual([]);
  });
});
