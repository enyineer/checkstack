/**
 * Pure, DOM-free display helpers for the cache runtime panel.
 *
 * They compute the size bars of the entries table and are kept here so they can
 * be unit-tested without rendering React.
 */

/**
 * Proportional width (as a percentage in `[0, 100]`) of an entry's size bar
 * relative to the largest size in the current page. Returns `null` when the
 * entry has no measurable size or the page maximum is non-positive, so callers
 * render no bar. Small non-zero entries are floored to a faintly visible 2%.
 */
export function sizeBarWidthPercent({
  byteSize,
  maxByteSize,
}: {
  byteSize: number | null | undefined;
  maxByteSize: number;
}): number | null {
  if (byteSize === null || byteSize === undefined) return null;
  if (maxByteSize <= 0) return null;
  const ratio = byteSize / maxByteSize;
  const percent = Math.min(100, Math.max(0, ratio * 100));
  if (percent === 0) return 0;
  return Math.max(2, percent);
}

/**
 * Largest non-null `byteSize` across a page of entries, or `0` when none of
 * them report a size. Used as the denominator for {@link sizeBarWidthPercent}.
 */
export function maxByteSize({
  entries,
}: {
  entries: ReadonlyArray<{ byteSize: number | null | undefined }>;
}): number {
  let max = 0;
  for (const entry of entries) {
    if (
      entry.byteSize !== null &&
      entry.byteSize !== undefined &&
      entry.byteSize > max
    ) {
      max = entry.byteSize;
    }
  }
  return max;
}
