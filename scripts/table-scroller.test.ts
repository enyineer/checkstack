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
 * Raw tables that deliberately do not use TableScroller: each scrolls inside
 * its own fixed-size box or never gets wide.
 */
const ALLOWED = new Set([
  // The primitive itself.
  "core/ui/src/components/Table.tsx",
  // A dashboard panel: scrolls inside the panel's own fixed-height box.
  "core/dashboards-frontend/src/visualizations/TableViz.tsx",
  // A chart legend: two narrow columns that wrap, never wider than the chart.
  "core/ui/src/components/charts/SeriesLegend.tsx",
  // ResultViewer timing and diff tables: three or four short numeric columns.
  "core/ui/src/components/ResultViewer/Panels.tsx",
]);

export function rawTableWithoutScroller({ source }: { source: string }): boolean {
  return /<table\b/.test(source) && !/<TableScroller\b/.test(source);
}

describe("tables scroll through TableScroller", () => {
  it("no raw <table> outside TableScroller", () => {
    const offenders = [
      ...new Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: ROOT }),
    ]
      .filter((file) => !/\.(test|stories)\.tsx$/.test(file))
      .filter((file) => !ALLOWED.has(file))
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
    expect(rawTableWithoutScroller({ source: "<TableScroller><table>" })).toBe(false);
  });
});
