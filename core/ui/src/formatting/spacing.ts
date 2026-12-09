/**
 * Spacing helpers for text set in a monospace face.
 *
 * In a monospace font every space is a full character cell wide, so a value
 * and its unit ("6 s", "04:21 PM") read as "6  s" / "04:21  PM". `Intl` also
 * separates the day period with U+202F (narrow no-break space), which a
 * monospace font usually lacks and renders through a wide fallback glyph.
 */

/** U+2009 THIN SPACE: a narrow gap that does not take a full mono cell. */
export const THIN_SPACE = " ";

/**
 * Replace every space-like character (regular, no-break, narrow no-break) with
 * a thin space, so a number and its unit sit close together in mono text.
 * Use it on short value strings (durations, clock times), not on prose.
 */
export function tightenSpaces(text: string): string {
  return text.replaceAll(/\s/g, THIN_SPACE);
}
