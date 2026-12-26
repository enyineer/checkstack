import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: nothing reaches for the app shell's scroll container directly.
 *
 * Below `md` the DOCUMENT scrolls the page, from `md` up the shell's `<main>`
 * does (see `core/ui/src/shell-scroll`). Code that hardcodes either one
 * (`document.querySelector("main")`, `closest("main")`, `#main-content`,
 * `document.scrollingElement`, `window.scrollTo` / `scrollY`, a hand-rolled
 * "walk up to the nearest `overflow-y: auto`" scroll-parent search) is right
 * at one breakpoint and silently wrong at the other: a sticky save bar
 * measured against the wrong box, a scrollspy that never fires, a restore that
 * scrolls nothing. Route every "which element scrolls / where is the
 * scrollport / scroll the page" question through the shared helper:
 * `getShellScrollElement`, `getShellScrollMetrics`, `getShellStickyTopInset`,
 * `scrollShellTo`, `subscribeShellScroll`, `useShellScrollContainer`.
 *
 * Scrolling a specific element of your own (`list.scrollTop = ...`,
 * `element.scrollIntoView(...)`) is fine: this guard is about the PAGE's
 * scroller. Comment lines are ignored. The helper's own directory is exempt.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];
const SKIP =
  /\.(test|stories)\.tsx?$|\/generated\/|core\/ui\/src\/shell-scroll\/|core\/screenshots\/|node_modules/;

export const SHELL_SCROLL_OFFENDERS: ReadonlyArray<{ name: string; pattern: RegExp }> = [
  {
    name: "queries the shell <main>",
    pattern: /\b(?:querySelector|closest)\(\s*["'`]main\b/,
  },
  {
    name: "reaches the shell <main> by id",
    pattern: /getElementById\(\s*["'`]main-content["'`]|["'`]#main-content["'`]/,
  },
  {
    name: "queries the shell scroll marker",
    pattern: /\b(?:querySelector|closest)\(\s*["'`][^"'`]*data-shell-scroll/,
  },
  {
    name: "reads document.scrollingElement",
    pattern: /\bscrollingElement\b/,
  },
  {
    name: "scrolls or measures the window directly",
    pattern:
      /\b(?:window|globalThis|self)\.(?:scrollTo|scrollBy|scrollY|scrollX|pageYOffset|pageXOffset|scroll)\b/,
  },
  {
    name: "scrolls the document element or body directly",
    pattern: /\b(?:documentElement|document\.body)\.(?:scrollTop|scrollTo|scrollBy)\b/,
  },
  {
    name: "hand-rolls a scroll-parent search",
    pattern:
      /\b(?:scrollParentOf|getScrollParent|findScrollParent|nearestScrollParent|getScrollableParent)\b|overflowY\s*===\s*["'](?:auto|scroll)["']/,
  },
];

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
    .filter(({ line }) => !isCommentLine({ line }))
    .flatMap(({ line, number }) =>
      SHELL_SCROLL_OFFENDERS.filter(({ pattern }) => pattern.test(line)).map(
        ({ name }) => `${number}: ${name}: ${line.trim()}`,
      ),
    );
}

describe("shell scroll container", () => {
  test("the patterns flag direct scroll-container access", () => {
    for (const bad of [
      'document.querySelector("main")',
      "el.closest('main')",
      'document.getElementById("main-content")',
      'const SELECTOR = "#main-content";',
      "document.scrollingElement?.scrollTop",
      "window.scrollTo({ top: 0 })",
      "globalThis.scrollY > 40",
      "document.documentElement.scrollTop = 0;",
      "function scrollParentOf(element: Element) {",
      'if (overflowY === "auto" || overflowY === "scroll") return parent;',
      'document.querySelector("[data-shell-scroll]")',
    ]) {
      expect(offendersIn({ source: bad }).length).toBeGreaterThan(0);
    }
  });

  test("the patterns allow scrolling your own elements and the helper API", () => {
    for (const good of [
      "list.scrollTop = list.scrollHeight;",
      "element.scrollIntoView({ block: 'nearest' });",
      "const { scrollTop } = getShellScrollMetrics();",
      "scrollShellTo({ top: 0 });",
      "// document.querySelector('main') is banned",
      " * window.scrollTo is banned",
      'document.querySelector("#section-1")',
      'getElementById("main-content-extra")',
    ]) {
      expect(offendersIn({ source: good })).toEqual([]);
    }
  });

  test("no frontend source reaches for the page's scroll container directly", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (SKIP.test(file)) continue;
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
