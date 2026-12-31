import { describe, expect, test } from "bun:test";
import { findHoverHighlights } from "./no-hover-highlight.logic";

/**
 * Unit tests for the guard's detector. The guard is only as trustworthy as its
 * precision: a detector that misses the pattern lets the bug back in, and one
 * that over-matches forces allowlists until nobody reads the failures.
 */
const find = (source: string) => findHoverHighlights({ file: "x.tsx", source });

describe("findHoverHighlights", () => {
  test("flags onMouseEnter feeding an index highlight", () => {
    const offenders = find(
      `<li onMouseEnter={() => setActive(index)} role="option" />`,
    );

    expect(offenders).toHaveLength(1);
    expect(offenders[0]?.setter).toBe("setActive");
    expect(offenders[0]?.line).toBe(1);
  });

  test("flags every highlight setter the kit uses", () => {
    const offenders = find(
      [
        `<li onMouseEnter={() => setActiveIndex(index)} />`,
        `<li onMouseEnter={() => setHighlighted(index)} />`,
        `<li onMouseEnter={() => setHighlightedKey(option.key)} />`,
      ].join("\n"),
    );

    expect(offenders.map((o) => o.setter)).toEqual([
      "setActiveIndex",
      "setHighlighted",
      "setHighlightedKey",
    ]);
    expect(offenders.map((o) => o.line)).toEqual([1, 2, 3]);
  });

  test("leaves a real-movement handler alone", () => {
    // The fix: `mousemove` only fires for actual pointer movement.
    expect(find(`<li onMouseMove={() => setActive(index)} />`)).toEqual([]);
  });

  test("leaves an unrelated onMouseEnter alone", () => {
    // Hover styling, a tooltip or a preload is not a highlight.
    expect(find(`<div onMouseEnter={() => setIsHovering(true)} />`)).toEqual([]);
    expect(find(`<div onMouseEnter={handleMouseEnter} />`)).toEqual([]);
    expect(find(`<div onMouseEnter={() => setTooltipOpen(true)} />`)).toEqual(
      [],
    );
  });

  test("leaves an onMouseEnter that only READS state alone", () => {
    expect(find(`<li onMouseEnter={() => track(active)} />`)).toEqual([]);
  });

  test("finds nothing in source with no pointer handlers", () => {
    expect(find(`export const x = 1;\n`)).toEqual([]);
  });
});
