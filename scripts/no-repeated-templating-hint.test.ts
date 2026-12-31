import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a config field description never says "Supports templating". A
 * templatable field already shows a "Templating" badge (see `TemplatableBadge`
 * in `@checkstack/ui`), so repeating it in every helper text is noise.
 */
const ROOT = join(import.meta.dir, "..");

describe("no repeated templating hint in field descriptions", () => {
  test("no source file writes 'Supports templating' in a string", async () => {
    const offenders: string[] = [];
    for (const pattern of ["core/**/src/**/*.{ts,tsx}", "plugins/**/src/**/*.{ts,tsx}"]) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/node_modules|\.test\.|\.stories\.|\/generated\//.test(file)) continue;
        if (readFileSync(join(ROOT, file), "utf8").includes("Supports templating")) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
