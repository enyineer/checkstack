import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { findHoverHighlights, type HoverHighlight } from "./no-hover-highlight.logic";

/**
 * Guard: a list option's highlight is moved only by a REAL pointer movement.
 *
 * The `#` mention picker failed its keyboard e2e about one run in three because
 * its option used `onMouseEnter` to set the highlight. The popover opens under a
 * cursor the author never moved (they left it on the button that opened the
 * form), the browser delivers `mouseenter` for the option that lands under it,
 * and the highlight silently jumped onto that record - so ArrowDown stepped
 * from the wrong option and Enter inserted it. `mousemove` only fires for real
 * pointer movement, so it is the handler to use. See
 * `no-hover-highlight.logic.ts`.
 */

const ROOT = join(import.meta.dir, "..");
const SOURCES = [
  "core/ui/src/**/*.{ts,tsx}",
  "core/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
];

describe("no hover-highlight without a real pointer move", () => {
  test("no option moves its highlight from onMouseEnter", async () => {
    const offenders: HoverHighlight[] = [];
    let scanned = 0;
    for (const pattern of SOURCES) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (/\.(?:test|stories)\.tsx?$/.test(file)) continue;
        const source = readFileSync(join(ROOT, file), "utf8");
        scanned++;
        offenders.push(...findHoverHighlights({ file, source }));
      }
    }
    expect(scanned).toBeGreaterThan(100);
    expect(
      offenders.map((o) => `${o.file}:${o.line} ${o.setter}`),
    ).toEqual([]);
  });
});
