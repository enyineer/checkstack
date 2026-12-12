/**
 * Categorical series styling for multi-series charts.
 *
 * Ten hues from the Porcelain chart tokens (`--chart-1..10`, validated for 3:1
 * contrast on the surface in light and dark, and for pairwise distinctness, by
 * `chart-palette.test.ts`). None of them is a status hue: green / amber / red
 * always mean status, never "series 4".
 *
 * Past ten series the hues repeat with a different dash pattern, so a 14-series
 * chart still has 14 distinguishable lines (the legend swatch shows the dash).
 */

/**
 * Token slots in assignment order: consecutive series differ as much as
 * possible (blue, grey, rose, teal, brown, slate, sand, olive, sky, ink; the
 * order maximises the smallest colour difference between neighbours).
 */
export const SERIES_TOKEN_ORDER: ReadonlyArray<number> = [
  1, 2, 8, 3, 4, 5, 7, 6, 9, 10,
];

/** Dash patterns for each repetition of the ten hues (SVG `stroke-dasharray`). */
export const SERIES_DASHES: ReadonlyArray<string | undefined> = [
  undefined,
  "6 3",
  "2 3",
  "8 3 2 3",
];

/** How one series is drawn. */
export interface SeriesStyle {
  /** CSS colour (a chart token). */
  color: string;
  /** SVG `stroke-dasharray`, undefined for a solid line. */
  dash: string | undefined;
  /** The `--chart-N` token number behind `color`. */
  slot: number;
}

/** The style of the series at `index` (0-based, in legend order). */
export function seriesStyle({ index }: { index: number }): SeriesStyle {
  const safe = Math.max(0, Math.floor(index));
  const slot = SERIES_TOKEN_ORDER[safe % SERIES_TOKEN_ORDER.length];
  const dash =
    SERIES_DASHES[
      Math.floor(safe / SERIES_TOKEN_ORDER.length) % SERIES_DASHES.length
    ];
  return { color: `hsl(var(--chart-${slot}))`, dash, slot };
}

/**
 * Styles by series id, in the order given. The index is the position among ALL
 * series (not just the visible ones), so hiding a series never recolours the
 * others.
 */
export function assignSeriesStyles({
  ids,
}: {
  ids: ReadonlyArray<string>;
}): Map<string, SeriesStyle> {
  return new Map(ids.map((id, index) => [id, seriesStyle({ index })]));
}
