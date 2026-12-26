import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a `description="..."` of a frontend component (an empty state, a
 * section, a card) never uses " - " as a dash inside a sentence. It reads as
 * a typo for an em-dash, which the copy rules also forbid. Use a colon, a
 * comma or a new sentence.
 */
const ROOT = join(import.meta.dir, "..");
const SPACED_DASH = /\bdescription="[^"\n]* - [^"\n]*"/;

/** Matches a JSX `description="..."` attribute that holds a spaced dash. */
export function hasSpacedDashDescription({ source }: { source: string }): boolean {
  return SPACED_DASH.test(source);
}

describe("no spaced dash in component descriptions", () => {
  test("no frontend package writes ' - ' inside a description attribute", async () => {
    const offenders: string[] = [];
    for (const pattern of ["core/**/src/**/*.tsx", "plugins/**/src/**/*.tsx"]) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/node_modules|\.test\.|\.stories\./.test(file)) continue;
        if (hasSpacedDashDescription({ source: readFileSync(join(ROOT, file), "utf8") })) {
          offenders.push(file);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the matcher flags a spaced dash and leaves a hyphenated word alone", () => {
    expect(hasSpacedDashDescription({ source: '<EmptyState description="Deploy it - anywhere." />' })).toBe(true);
    expect(hasSpacedDashDescription({ source: '<EmptyState description="An air-gapped network." />' })).toBe(false);
  });
});
