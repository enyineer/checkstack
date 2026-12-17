import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a page-level `sticky top-*` pins BELOW the shell's top bar.
 *
 * Below `lg` the document scrolls and the top bar is `position: sticky`, so a
 * page element written `sticky top-0` pins at the viewport top, hidden behind
 * the (higher, opaque) bar. A page-level sticky header must use
 * `SHELL_STICKY_TOP_CLASS` (`top-[var(--shell-top-offset,0px)]`, 0 inside
 * `<main>` from `lg` up) or `top-[var(--shell-top-offset...)]` directly.
 *
 * Offsets that are right as they are carry a `shell-sticky-ok: <reason>` comment
 * on the same line or up to 4 lines above: a sticky inside its own scrollport
 * (a table in an `overflow-auto` box, a Sheet/Dialog, which reset the offset),
 * or one shown only from `lg` up where `<main>` is the scroller.
 *
 * Only string literals holding both `sticky` and a `top-*` utility are
 * checked; the shell chrome itself (top bar, sidebar, right panel) pins with
 * `env()`/`--shell-top-offset` and passes.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];
const SKIP =
  /\.(test|stories)\.tsx?$|\/generated\/|core\/ui\/src\/shell-scroll\/|node_modules/;
const MARKER = "shell-sticky-ok";
const LOOKBACK_LINES = 4;

const LITERAL = /"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`/g;
const STICKY = /(?:^|[\s:])sticky(?=$|\s)/;
const TOP_UTILITY = /(?:^|[\s])(?:[\w[\]-]+:)*-?top-(\S+)/g;

export function isShellAwareTop({ value }: { value: string }): boolean {
  return value.startsWith("[var(--shell-top-offset") || value.startsWith("[env(");
}

export function offendersIn({ source }: { source: string }): string[] {
  const lines = source.split("\n");
  const hits: string[] = [];
  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    if (trimmed.startsWith("*") || trimmed.startsWith("//") || trimmed.startsWith("/*")) {
      continue;
    }
    for (const match of line.matchAll(LITERAL)) {
      const literal = match[1] ?? match[2] ?? match[3] ?? "";
      if (!STICKY.test(literal)) continue;
      const tops = [...literal.matchAll(TOP_UTILITY)].map((top) => top[1] ?? "");
      if (tops.length === 0 || tops.every((value) => isShellAwareTop({ value }))) continue;
      const window = lines.slice(Math.max(0, index - LOOKBACK_LINES), index + 1).join("\n");
      if (window.includes(MARKER)) continue;
      hits.push(`${index + 1}: ${trimmed}`);
    }
  }
  return hits;
}

describe("page-level sticky top offsets", () => {
  test("flags a sticky top-0 and accepts the shell-aware forms", () => {
    for (const bad of [
      'className="sticky top-0 z-10"',
      'className="max-md:sticky max-md:top-0"',
      "className={cn('sticky top-4 bg-card')}",
      "const c = `flex sticky top-2`;",
    ]) {
      expect(offendersIn({ source: bad }).length).toBeGreaterThan(0);
    }
    for (const good of [
      'className="sticky top-[var(--shell-top-offset,0px)] z-10"',
      'className="sticky top-[env(safe-area-inset-top)]"',
      'className="sticky bottom-0"',
      'className="top-0 absolute"',
      '// shell-sticky-ok: own scrollport\nclassName="sticky top-0"',
      "// className=\"sticky top-0\"",
    ]) {
      expect(offendersIn({ source: good })).toEqual([]);
    }
  });

  test("no frontend source pins a page element at a bare sticky top", async () => {
    const offenders: string[] = [];
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (SKIP.test(file)) continue;
        for (const hit of offendersIn({ source: readFileSync(join(ROOT, file), "utf8") })) {
          offenders.push(`${file}:${hit}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
