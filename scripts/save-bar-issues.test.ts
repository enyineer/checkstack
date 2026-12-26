import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dirname, "..");
/** `issues={showErrors ? issues : []}`: the problems held back until the page's own flag is set. */
const HELD_BACK = /issues=\{\s*show\w*\s*\?/;

/** The `<EditorSaveBar ...>` openings of a file, up to the first closing of the tag. */
function saveBars(source: string): string[] {
  return source.split("<EditorSaveBar").slice(1).map((rest) => rest.split(/\n\s*\/?>/)[0] ?? rest);
}

/**
 * The save bar decides itself when problems show: after a try to save. It reads
 * `issues` at that moment, so a page that passes them only after its own click
 * handler ran leaves the first click without an answer.
 */
describe("the save bar gets its problems from the start", () => {
  test("no page holds them back behind a flag", () => {
    const found: string[] = [];
    for (const pattern of ["core/*/src/**/*.tsx", "plugins/*/src/**/*.tsx"]) {
      for (const file of new Glob(pattern).scanSync({ cwd: ROOT })) {
        if (file.includes(".test.")) continue;
        const source = readFileSync(path.join(ROOT, file), "utf8");
        if (saveBars(source).some((bar) => HELD_BACK.test(bar))) found.push(file);
      }
    }
    expect(found).toEqual([]);
  });

  test("the check sees such a page", () => {
    expect(saveBars("<EditorSaveBar\n  issues={showErrors ? issues : []}\n/>").some((bar) => HELD_BACK.test(bar))).toBe(true);
  });
});
