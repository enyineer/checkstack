import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Guard (L3 of the final architecture critique): no double cast that erases a
 * typed value into `Record<string, unknown>`.
 *
 * `value as unknown as Record<string, unknown>` silenced real mismatches (an
 * automation definition written to a loosely typed jsonb column, a wall-view
 * payload) and accepts a non-object without complaint. Type the column
 * (`jsonb(...).$type<TheSchemaType>()`) or use `toRecord(value)` from
 * `@checkstack/common` at a genuine JSON boundary.
 */
const ROOT = path.resolve(import.meta.dir, "..");
const ERASE_CAST = /as\s+unknown\s+as\s+Record<\s*string\s*,\s*unknown\s*>/;

describe("no Record erase casts", () => {
  it("the pattern matches the multi-line cast", () => {
    expect(ERASE_CAST.test("x as unknown as Record<\n  string,\n  unknown\n>")).toBe(true);
    expect(ERASE_CAST.test("x as unknown as Record<string, Handler>")).toBe(false);
  });

  it("no source file erases a typed value with a double cast", () => {
    const offenders: string[] = [];
    for (const pattern of ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}", "scripts/**/*.ts"]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (/\.(test|stories)\.tsx?$/.test(file) || file.includes("/generated/")) continue;
        if (ERASE_CAST.test(readFileSync(path.join(ROOT, file), "utf8"))) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
