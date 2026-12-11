/**
 * Guard: every table scrolls sideways through `TableScroller` (`@checkstack/ui`),
 * so a wide table on a long page keeps a reachable horizontal scrollbar (it
 * sticks to the bottom of the screen), is keyboard-scrollable, and shows that
 * more columns are hidden. A raw `<table>` in a plain `overflow-x-auto` div
 * puts the only scrollbar at the very bottom of the table, out of reach for
 * people without a trackpad.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

/**
 * A raw `<table>` that neither goes through TableScroller nor scrolls inside a
 * bounded box of its own. A table inside an `overflow-auto` box (both axes, a
 * fixed-size dashboard panel) has its scrollbars at the box edge, which stays
 * in view; only a table on the page flow needs the sticky scrollbar.
 */
export function rawTableWithoutScroller({ source }: { source: string }): boolean {
  return (
    /<table\b/.test(source) &&
    !/<TableScroller\b/.test(source) &&
    !/\boverflow-auto\b/.test(source)
  );
}

describe("tables scroll through TableScroller", () => {
  it("no raw <table> outside TableScroller", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !/\.(test|stories)\.tsx$/.test(file))
      .filter((file) =>
        rawTableWithoutScroller({ source: readFileSync(path.join(ROOT, file), "utf8") }),
      );
    expect(offenders).toEqual([]);
  });

  it("no table sits in its own overflow-x-auto wrapper (it traps the sticky scrollbar)", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !/\.(test|stories)\.tsx$/.test(file))
      .filter((file) => {
        const source = readFileSync(path.join(ROOT, file), "utf8");
        return /<(Table|DataTable)\b/.test(source) && /\boverflow-x-auto\b/.test(source);
      });
    expect(offenders).toEqual([]);
  });

  it("recognises the pattern", () => {
    expect(rawTableWithoutScroller({ source: '<div className="overflow-x-auto"><table>' })).toBe(true);
    expect(rawTableWithoutScroller({ source: "<table>" })).toBe(true);
    expect(rawTableWithoutScroller({ source: "<TableScroller><table>" })).toBe(false);
    expect(
      rawTableWithoutScroller({ source: '<div className="h-full overflow-auto"><table>' }),
    ).toBe(false);
  });
});
