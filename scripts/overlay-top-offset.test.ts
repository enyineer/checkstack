import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

/**
 * Layout guard (LATE-15): `--shell-top-offset` is the height of the app's top
 * bar on a phone. A sticky header inside an overlay (a sheet, a dialog, a
 * drawer, the right panel) has no top bar above it, so every overlay that
 * scrolls sets the offset to 0. Without it the header floats 70 px too low and
 * covers rows.
 */

const ROOT = path.join(import.meta.dir, "..");
const RESET = "[--shell-top-offset:0px]";

/** Overlays whose content never holds a sticky header, with why. */
const EXCEPTIONS: Record<string, string> = {};

/** A class string of a layer pinned to the screen that is as tall as it or its content. */
const OVERLAY = /"[^"\n]*\bfixed\b[^"\n]*\b(?:inset-x-0 bottom-0|inset-y-0|bottom-0)\b[^"\n]*"/g;

describe("scrolling overlays reset the top bar offset", () => {
  test("the shared sheet, dialog and the right panel do", () => {
    for (const file of [
      "core/ui/src/components/Sheet.tsx",
      "core/ui/src/components/Dialog.tsx",
      "core/frontend/src/shell/RightPanel.tsx",
      "core/healthcheck-frontend/src/components/editor/TestPanel.tsx",
    ]) {
      expect(readFileSync(path.join(ROOT, file), "utf8")).toContain(RESET);
    }
  });

  test("so does every overlay a page builds itself", () => {
    const offenders = [...new Glob("{core,plugins}/*/src/**/*.{ts,tsx}").scanSync({ cwd: ROOT })]
      .filter((file) => !/\.test\.tsx?$/.test(file) && !(file in EXCEPTIONS))
      .filter((file) => {
        const source = readFileSync(path.join(ROOT, file), "utf8");
        const overlays = source.match(OVERLAY) ?? [];
        return overlays.length > 0 && /overflow-(?:y-)?auto/.test(source) && !source.includes(RESET);
      });
    expect(offenders).toEqual([]);
  });
});
