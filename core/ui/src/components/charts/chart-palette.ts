/**
 * Categorical series styling for multi-series charts: the ONE place that says
 * how series number N looks. The line, the legend swatch and the tooltip row all
 * read colour and dash from here.
 *
 * Nine hues and the ink from the Porcelain chart tokens. `chart-palette.test.ts`
 * measures the shipped values in light and dark, for normal vision and for the
 * three kinds of colour blindness. None of them is a status hue: green / amber /
 * red always mean status, never "series 4".
 *
 * Colour never carries identity alone: where two hues get close for a
 * colour-blind reader the later one is dashed, and past ten series the hues
 * repeat with dashes that the first ten never use. 40 series are all different.
 */

/**
 * Token slots in assignment order (blue, pink, brown, sky, olive, wine, slate
 * blue, rose, periwinkle, ink). The order maximises the smallest colour difference
 * between neighbours and among the first five.
 */
export const SERIES_TOKEN_ORDER: ReadonlyArray<number> = [
  1, 2, 4, 3, 6, 8, 5, 7, 9, 10,
];

/** Dashes of the first ten series, by position (undefined is solid). */
export const FIRST_ROUND_DASHES: ReadonlyArray<string | undefined> = [
  undefined,
  undefined,
  undefined,
  undefined,
  undefined,
  "6 3",
  "6 3",
  "2 3",
  "2 3",
  undefined,
];

/** The dash of every later round of the ten hues; none is a first-round dash. */
export const REPEAT_DASHES: ReadonlyArray<string> = ["8 3 2 3", "12 3", "4 2 1 2"];

/** The neutral "everything else" series / slice; always drawn hatched or dashed. */
export const OTHER_SERIES_COLOR = "hsl(var(--chart-other))";
/** The dash of an "Other" line. */
export const OTHER_SERIES_DASH = "1 3";

/** How one series is drawn. */
export interface SeriesStyle {
  /** CSS colour (a chart token). */
  color: string;
  /** SVG `stroke-dasharray`, undefined for a solid line. */
  dash: string | undefined;
  /** The `--chart-N` token number behind `color`; undefined for "Other". */
  slot: number | undefined;
}

/** The style of the summed "Other" series: grey, dotted, hatched when filled. */
export const OTHER_SERIES_STYLE: SeriesStyle = {
  color: OTHER_SERIES_COLOR,
  dash: OTHER_SERIES_DASH,
  slot: undefined,
};

/** The style of the series at `index` (0-based, in legend order). */
export function seriesStyle({ index }: { index: number }): SeriesStyle {
  const safe = Math.max(0, Math.floor(index));
  const position = safe % SERIES_TOKEN_ORDER.length;
  const round = Math.floor(safe / SERIES_TOKEN_ORDER.length);
  const slot = SERIES_TOKEN_ORDER[position] ?? 1;
  const dash =
    round === 0
      ? FIRST_ROUND_DASHES[position]
      : REPEAT_DASHES[(round - 1) % REPEAT_DASHES.length];
  return { color: `hsl(var(--chart-${slot}))`, dash, slot };
}

/**
 * Styles by series id, in the order given. The index is the position among ALL
 * series (not just the visible ones), so hiding a series never recolours the
 * others. Ids in `otherIds` take the "Other" style and use up no colour.
 */
export function assignSeriesStyles({
  ids,
  otherIds,
}: {
  ids: ReadonlyArray<string>;
  otherIds?: ReadonlySet<string>;
}): Map<string, SeriesStyle> {
  let index = 0;
  return new Map(
    ids.map((id) =>
      otherIds?.has(id)
        ? [id, OTHER_SERIES_STYLE]
        : [id, seriesStyle({ index: index++ })],
    ),
  );
}
