import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";

/**
 * Guard: a bar pinned to the bottom of the page tells the page how much it
 * covers (`useShellBottomBar`), so a control that is tabbed or jumped to never
 * lands under it. A sticky bottom inside its own scroll box carries a
 * `shell-sticky-ok: <reason>` comment on the same line or up to 4 lines above.
 */

const ROOT = join(import.meta.dir, "..");
const PATTERNS = ["core/*/src/**/*.{ts,tsx}", "plugins/*/src/**/*.{ts,tsx}"];
const SKIP = /\.(test|stories)\.tsx?$|\/generated\/|node_modules/;
const STICKY_BOTTOM = /["'`\s:]sticky(?=\s)[^"'`]*\s-?(?:[\w[\]-]+:)*-?bottom-/;
/** Being rewritten in batch W1-C, which adopts the hook and removes the entry. */
const PENDING: readonly string[] = ["core/ui/src/components/DynamicForm/SchemaForm.tsx"];

function offendersIn({ source }: { source: string }): number[] {
  if (/ref=\{[^}]*\}/.test(source) && source.includes("useShellBottomBar()")) return [];
  const lines = source.split("\n");
  return lines.flatMap((line, index) => {
    if (/^\s*(\*|\/\/|\/\*)/.test(line) || !STICKY_BOTTOM.test(line)) return [];
    return lines.slice(Math.max(0, index - 4), index + 1).join("\n").includes("shell-sticky-ok") ? [] : [index + 1];
  });
}

describe("bars pinned to the bottom of the page", () => {
  test("flags a bare sticky bottom and accepts the hook or a reason", () => {
    expect(offendersIn({ source: '<div className="sticky bottom-0 z-10">' })).toEqual([1]);
    expect(offendersIn({ source: '"sticky -bottom-6 z-10"' })).toEqual([1]);
    expect(offendersIn({ source: '// shell-sticky-ok: own box\n"sticky bottom-0"' })).toEqual([]);
    expect(
      offendersIn({ source: 'const r = useShellBottomBar();\n<div ref={r} className="sticky bottom-0">' }),
    ).toEqual([]);
    expect(offendersIn({ source: '"sticky top-0"' })).toEqual([]);
  });

  test("every pinned bar in the repo publishes its height", async () => {
    const offenders = new Set<string>();
    for (const pattern of PATTERNS) {
      for await (const file of new Glob(pattern).scan(ROOT)) {
        if (SKIP.test(file)) continue;
        if (offendersIn({ source: readFileSync(join(ROOT, file), "utf8") }).length > 0) offenders.add(file);
      }
    }
    // Exact: a new bar fails, and so does an entry that is fixed but still listed.
    expect([...offenders].toSorted()).toEqual([...PENDING].toSorted());
  });
});
