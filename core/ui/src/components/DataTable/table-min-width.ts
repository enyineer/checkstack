/**
 * The narrowest a DataTable may get before it scrolls sideways instead.
 *
 * A fixed-layout table (`fixedLayout`) sizes columns from their declared
 * widths, and a `truncate` column has `max-width: 0`; in both cases the
 * browser happily squeezes the flexible columns to nothing on a narrow screen
 * (a name column one word per line, headers drawn on top of each other). So
 * the table gets a `min-width`: the declared widths plus a floor for every
 * flexible column, and the wrapper scrolls horizontally below that.
 */

/** The narrowest a flexible (undeclared-width or `truncate`) column gets. */
export const FLEX_COLUMN_MIN = "12rem";

export interface MinWidthColumn {
  width?: string;
  truncate?: boolean;
  desktopOnly?: boolean;
}

/**
 * The table's minimum width as a CSS length, or `undefined` when the table
 * needs none (auto layout without truncating columns sizes itself from its
 * content and never squeezes a column below it).
 */
export function tableMinWidth({
  columns,
  fixedLayout,
  includeDesktopOnly,
}: {
  columns: readonly MinWidthColumn[];
  fixedLayout: boolean;
  includeDesktopOnly: boolean;
}): string | undefined {
  const visible = columns.filter((c) => includeDesktopOnly || !c.desktopOnly);
  const needsFloor = fixedLayout || visible.some((c) => c.truncate);
  if (!needsFloor || visible.length === 0) return undefined;
  const parts = visible.map((c) =>
    fixedLayout
      ? (c.width ?? FLEX_COLUMN_MIN)
      : c.truncate
        ? FLEX_COLUMN_MIN
        : (c.width ?? "0px"),
  );
  return parts.length === 1 ? parts[0] : `calc(${parts.join(" + ")})`;
}
