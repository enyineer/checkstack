/**
 * A table panel adapts to its width: when the columns would each get less room
 * than a readable cell needs, it switches to a compact density (smaller type and
 * padding, narrower truncation) so the table fits instead of being cut off at
 * the panel edge. Whatever still does not fit scrolls (the container is
 * `overflow-auto`).
 */
export type TableDensity = "comfortable" | "compact";

/** The narrowest comfortable column, in px. */
export const MIN_COMFORTABLE_COLUMN_PX = 120;

export function tableDensity({
  width,
  columnCount,
}: {
  width: number;
  columnCount: number;
}): TableDensity {
  if (columnCount <= 0) return "comfortable";
  return width / columnCount < MIN_COMFORTABLE_COLUMN_PX ? "compact" : "comfortable";
}
