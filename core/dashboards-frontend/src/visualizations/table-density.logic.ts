/**
 * A table panel adapts to its width: when the columns would each get less room
 * than a readable cell needs, it switches to a compact density (smaller type and
 * padding, narrower truncation) so the table fits instead of being cut off at
 * the panel edge, and into stacked cards when even that cannot fit. Whatever
 * still does not fit scrolls (the container is `overflow-auto`).
 */
export type TableDensity = "comfortable" | "compact" | "stacked";

/** The narrowest comfortable column, in px. */
export const MIN_COMFORTABLE_COLUMN_PX = 120;

/**
 * Below this much room per column even compact type cannot show a table (a
 * 7-column SLO table on a phone): each row becomes a small card instead, the
 * first column as its title and the others as label/value pairs.
 */
export const MIN_COMPACT_COLUMN_PX = 64;

export function tableDensity({
  width,
  columnCount,
}: {
  width: number;
  columnCount: number;
}): TableDensity {
  if (columnCount <= 0) return "comfortable";
  const perColumn = width / columnCount;
  if (perColumn < MIN_COMPACT_COLUMN_PX && columnCount > 3) return "stacked";
  return perColumn < MIN_COMFORTABLE_COLUMN_PX ? "compact" : "comfortable";
}
