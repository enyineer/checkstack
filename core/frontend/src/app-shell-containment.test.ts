/**
 * Guard: the app shell's fixed-height container and its scrolling `<main>`
 * are positioned (`relative`). Absolutely positioned descendants (every
 * `sr-only` label, popover anchors) use the nearest positioned ancestor as
 * their containing block; with none they escaped the overflow containers,
 * grew the DOCUMENT to several screens, and any `scrollIntoView` (the health
 * check editor's section jumps) scrolled the window, pushing the header and
 * banners off screen with no way back (the shell is overflow-hidden).
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const source = readFileSync(path.join(import.meta.dir, "App.tsx"), "utf8");

function classNamesOf({ pattern }: { pattern: RegExp }): string[] {
  return [...source.matchAll(pattern)].map((match) => match[1] ?? "");
}

describe("app shell contains absolutely positioned content", () => {
  it("positions the fixed-height shell container", () => {
    const shells = classNamesOf({ pattern: /<div className="([^"]*)"/g }).filter((classes) => {
      const list = classes.split(/\s+/);
      return list.includes("h-screen") && list.includes("overflow-hidden");
    });
    expect(shells.length).toBeGreaterThan(0);
    for (const classes of shells) expect(classes.split(/\s+/)).toContain("relative");
  });

  it("positions the scrolling main", () => {
    const mains = classNamesOf({ pattern: /<main\s+className="([^"]*)"/g });
    expect(mains.length).toBeGreaterThan(0);
    for (const classes of mains) {
      expect(classes.split(/\s+/)).toContain("overflow-y-auto");
      expect(classes.split(/\s+/)).toContain("relative");
    }
  });
});
