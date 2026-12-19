/**
 * Guard: a DataTable column declares its width with `width: "14rem"`, never a
 * `w-*` class in `headClassName`. The table derives its minimum width from
 * `width` (see `core/ui/src/components/DataTable/table-min-width.ts`); a width
 * hidden in a class is invisible to it, so a narrow screen squeezed the other
 * columns to one word per line (the automations list did).
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const WIDTH_CLASS = /headClassName:\s*["'`][^"'`]*(?<![\w-])w-(?:\d|px|\[)/;

describe("DataTable columns declare width as data", () => {
  it("finds no width class in a column's headClassName", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/{src,stories}/**/*.tsx").scanSync({ cwd: ROOT }),
    ].filter((file) => WIDTH_CLASS.test(readFileSync(path.join(ROOT, file), "utf8")));
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern", () => {
    expect(WIDTH_CLASS.test('headClassName: "w-24 text-right",')).toBe(true);
    expect(WIDTH_CLASS.test('headClassName: "w-[140px]",')).toBe(true);
    expect(WIDTH_CLASS.test('headClassName: "text-right",')).toBe(false);
    expect(WIDTH_CLASS.test('headClassName: "max-w-0",')).toBe(false);
  });
});
