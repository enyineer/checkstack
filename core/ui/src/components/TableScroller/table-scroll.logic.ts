/**
 * Pure state of a horizontally scrolling table. No DOM, unit-tested directly.
 */
import { isScrollableOverflow } from "../../shell-scroll/shell-scroll";

export interface HorizontalScrollState {
  /** The content is wider than the visible area. */
  overflowing: boolean;
  /** Content is hidden to the left (show the left edge fade). */
  moreLeft: boolean;
  /** Content is hidden to the right (show the right edge fade). */
  moreRight: boolean;
}

/** Sub-pixel layouts report e.g. 0.5px of "overflow"; ignore that. */
const EPSILON = 1;

export function horizontalScrollState({
  scrollLeft,
  scrollWidth,
  clientWidth,
}: {
  scrollLeft: number;
  scrollWidth: number;
  clientWidth: number;
}): HorizontalScrollState {
  const overflowing = scrollWidth - clientWidth > EPSILON;
  if (!overflowing) return { overflowing, moreLeft: false, moreRight: false };
  return {
    overflowing,
    moreLeft: scrollLeft > EPSILON,
    moreRight: scrollLeft + clientWidth < scrollWidth - EPSILON,
  };
}

export function sameScrollState(
  a: HorizontalScrollState,
  b: HorizontalScrollState,
): boolean {
  return (
    a.overflowing === b.overflowing &&
    a.moreLeft === b.moreLeft &&
    a.moreRight === b.moreRight
  );
}

/** The computed overflow of one ancestor, nearest first. */
export interface AncestorOverflow {
  overflowX: string;
  overflowY: string;
  /** Its content is taller than it (it really scrolls vertically). */
  scrollsVertically: boolean;
}

const CLIPS = new Set(["hidden", "auto", "scroll"]);

/**
 * Index of the first ancestor that would trap the table's sticky scrollbar:
 * one that clips or scrolls (`overflow: hidden | auto | scroll` on either
 * axis) but is not the container that scrolls the page vertically, e.g. an
 * `overflow-hidden` card or an old `overflow-x-auto` wrapper. `-1` when the
 * page scroller is reached first.
 */
export function findStickyBlocker({
  ancestors,
}: {
  ancestors: readonly AncestorOverflow[];
}): number {
  for (const [index, ancestor] of ancestors.entries()) {
    const { overflowX, overflowY, scrollsVertically } = ancestor;
    if (scrollsVertically && isScrollableOverflow({ overflowY })) {
      return -1;
    }
    if (CLIPS.has(overflowX) || CLIPS.has(overflowY)) return index;
  }
  return -1;
}
