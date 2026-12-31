/**
 * Guard logic: a list option's highlight is never moved by `mouseenter`.
 *
 * A browser also delivers `mouseenter` for an element that merely comes to sit
 * under a pointer that has NOT moved - the popup opens under the cursor, or the
 * list is replaced/reordered under it. A picker that moves its highlight on
 * `mouseenter` therefore silently selects a record the author never pointed at,
 * and the next Enter inserts that record instead of the first suggestion.
 *
 * `mousemove` is delivered only for real pointer movement, so it is the handler
 * to use. This module finds the offending shape in source so the whole kit is
 * covered rather than the one component that was reported.
 *
 * Pure and file-system free so the detector itself is unit-tested.
 */

/** One `onMouseEnter` handler that sets a list highlight. */
export interface HoverHighlight {
  file: string;
  /** 1-based line of the handler. */
  line: number;
  /** The setter it calls, e.g. `setActive`. */
  setter: string;
}

/**
 * `onMouseEnter` whose handler calls a highlight/active setter.
 *
 * Deliberately narrow: it only matches a pointer handler that feeds a
 * highlight setter on the SAME line, which is how every combobox in the kit is
 * written. `onMouseEnter` used for a tooltip, a hover style or a preload is not
 * a highlight and is left alone, as is a handler that only reads state.
 */
const HOVER_HIGHLIGHT = new RegExp(
  String.raw`onMouseEnter=\{[^}]*\b(set(?:Active|ActiveIndex|Highlighted|HighlightedIndex|HighlightedKey))\s*\(`,
);

/** Every `onMouseEnter`-driven highlight in one file's source. */
export function findHoverHighlights({
  file,
  source,
}: {
  file: string;
  source: string;
}): HoverHighlight[] {
  const offenders: HoverHighlight[] = [];
  const lines = source.split("\n");
  for (const [index, text] of lines.entries()) {
    const match = HOVER_HIGHLIGHT.exec(text);
    const setter = match?.[1];
    if (setter !== undefined) {
      offenders.push({ file, line: index + 1, setter });
    }
  }
  return offenders;
}
