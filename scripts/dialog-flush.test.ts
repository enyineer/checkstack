/**
 * Guards for what a dialog brings itself, so no caller adds it again.
 *
 * - Padding: a dialog that removes its padding must use `<DialogContent flush>`,
 *   not `className="p-0"`. The body keeps a negative-margin focus-ring gutter
 *   that only fits inside the padding; without the padding it hangs outside the
 *   dialog and the whole dialog scrolls sideways (the automation Add dialog did).
 * - The footer gap (J-27): the space above the buttons comes from the dialog. A
 *   margin or top padding on `<DialogFooter>` adds a second one, a hole.
 * - Discarding edits (LATE-21): "Keep editing" is the main button, which only
 *   `useUnsavedChangesGuard` and `confirmDiscard` do. A page never asks
 *   "Discard ...?" with a free-form `confirm({ ... })`.
 * - Typing a name (LATE-34): the dialog itself says "Type X to confirm". A page
 *   that writes it too asks twice.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");
const UNPADDED = /<DialogContent\b[^>]*className=["'{][^>]*\bp(?:x)?-0\b/;
const FOOTER_GAP = /<DialogFooter\b[^>]*className=["'{][^>]*(?<![\w-])-?(?:m[ty]?|p[ty]?)-[\d[]/;
const OWN_TYPE_TO_CONFIRM = /\bType\s(?:(?!\n\s*\n)[^"`]){0,120}?\bto confirm\b/;
const FREE_DISCARD = /\bconfirm\(\{[^}]*\btitle:\s*["'`]Discard\b/;

const sources = [...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT })].map(
  (file) => ({ file, text: readFileSync(path.join(ROOT, file), "utf8") }),
);

function offenders({ pattern }: { pattern: RegExp }): string[] {
  return sources.filter(({ text }) => pattern.test(text)).map(({ file }) => file);
}

describe("unpadded dialogs use the flush option", () => {
  it("finds no DialogContent with className p-0", () => {
    expect(offenders({ pattern: UNPADDED })).toEqual([]);
  });

  it("recognizes the pattern", () => {
    expect(UNPADDED.test('<DialogContent size="xl" className="p-0">')).toBe(true);
    expect(UNPADDED.test('<DialogContent size="xl" flush>')).toBe(false);
  });
});

describe("the space above dialog buttons comes from the dialog", () => {
  it("finds no DialogFooter with its own margin or top padding", () => {
    expect(offenders({ pattern: FOOTER_GAP })).toEqual([]);
  });

  it("recognizes the pattern", () => {
    expect(FOOTER_GAP.test('<DialogFooter className="mt-4">')).toBe(true);
    expect(FOOTER_GAP.test('<DialogFooter className="sm:justify-between pt-2">')).toBe(true);
    expect(FOOTER_GAP.test('<DialogFooter className="sm:justify-between">')).toBe(false);
  });
});

describe("discarding edits keeps staying as the main answer", () => {
  it("finds no free-form discard question", () => {
    expect(offenders({ pattern: FREE_DISCARD })).toEqual([]);
  });

  it("recognizes the pattern", () => {
    expect(FREE_DISCARD.test('await confirm({\n  title: "Discard changes?",')).toBe(true);
    expect(FREE_DISCARD.test("await confirm.confirmDiscard()")).toBe(false);
  });
});

describe("only the dialog asks to type a name", () => {
  it("finds no page with its own instruction", () => {
    const own = offenders({ pattern: OWN_TYPE_TO_CONFIRM }).filter(
      (file) => !file.startsWith("core/ui/") && !file.endsWith(".test.tsx"),
    );
    // The label of its one field, handed to the dialog (`confirmPhraseLabel`).
    expect(own).toEqual(["core/telemetry-frontend/src/components/StreamDangerZone.tsx"]);
  });

  it("recognizes the pattern", () => {
    expect(OWN_TYPE_TO_CONFIRM.test("Type <code>{name}</code> to confirm.")).toBe(true);
  });
});
