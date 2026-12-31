import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: full-height surfaces use the DYNAMIC viewport (`dvh`), never `vh`.
 *
 * On a phone `100vh` / `h-screen` is the viewport with the browser toolbars
 * HIDDEN. The app shell is a fixed-height box with an inner scroller, so the
 * document itself never scrolls and the toolbar never collapses: the bottom of
 * every page (Home's last row, an editor's save bar) sat UNDER Firefox for
 * Android's bottom toolbar and the gesture bar, out of reach. `h-dvh` /
 * `min-h-dvh` / `[60dvh]` track the visible viewport. The same goes for
 * dialog / drawer / panel max heights written with `vh`.
 *
 * Comment lines are ignored. The one opt-out is a line marked `vh-fallback`:
 * the `@supports not (height: 100dvh)` fallback in `core/frontend/src/index.css`
 * for browsers without dynamic-viewport units. No surface wants the large
 * viewport, so there is no other marker.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = [
  "core/*/src/**/*.{ts,tsx,css}",
  "plugins/*/src/**/*.{ts,tsx,css}",
  "core/frontend/index.html",
];
const SKIP = /\.(test|stories)\.tsx?$|\/generated\//;

/** `h-screen` family, or a raw `<number>vh` (not preceded by d/s/l: dvh, svh, lvh). */
export const VIEWPORT_UNIT_OFFENDER =
  /\b(?:min-h|max-h|h)-screen\b|(?<![\w.])\d+(?:\.\d+)?vh\b/;

export function isCommentLine({ line }: { line: string }): boolean {
  const trimmed = line.trim();
  return (
    trimmed.startsWith("*") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/*")
  );
}

export function offendersIn({ source }: { source: string }): string[] {
  return source
    .split("\n")
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(
      ({ line }) =>
        !isCommentLine({ line }) &&
        !line.includes("vh-fallback") &&
        VIEWPORT_UNIT_OFFENDER.test(line),
    )
    .map(({ line, number }) => `${number}: ${line.trim()}`);
}

describe("viewport units", () => {
  test("the pattern flags vh and h-screen but not dvh", () => {
    for (const bad of [
      'className="h-screen"',
      'className="min-h-screen"',
      'className="max-h-screen"',
      'className="max-h-[60vh]"',
      "height: 100vh;",
      "height: 50.5vh",
    ]) {
      expect(VIEWPORT_UNIT_OFFENDER.test(bad)).toBe(true);
    }
    for (const good of [
      'className="h-dvh"',
      'className="min-h-dvh"',
      'className="max-h-[60dvh]"',
      "height: 100dvh;",
      "height: 100svh;",
      "width-[96vw]",
    ]) {
      expect(VIEWPORT_UNIT_OFFENDER.test(good)).toBe(false);
    }
  });

  test("no frontend source sizes a surface with vh or h-screen", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (SKIP.test(file) || file.includes("node_modules")) continue;
        for (const hit of offendersIn({
          source: readFileSync(join(ROOT, file), "utf8"),
        })) {
          offenders.push(`${file}:${hit}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
