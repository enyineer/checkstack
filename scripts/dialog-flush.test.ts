/**
 * Guard: a dialog that removes its padding must use `<DialogContent flush>`,
 * not `className="p-0"`. The body keeps a negative-margin focus-ring gutter
 * that only fits inside the padding; without the padding it hangs outside the
 * dialog and the whole dialog scrolls sideways (the automation Add dialog did).
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const UNPADDED = /<DialogContent\b[^>]*className=["'{][^>]*\bp(?:x)?-0\b/;

describe("unpadded dialogs use the flush option", () => {
  it("finds no DialogContent with className p-0", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT }),
    ].filter((file) =>
      UNPADDED.test(readFileSync(path.join(ROOT, file), "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern", () => {
    expect(UNPADDED.test('<DialogContent size="xl" className="p-0">')).toBe(true);
    expect(UNPADDED.test('<DialogContent size="xl" flush>')).toBe(false);
  });
});
