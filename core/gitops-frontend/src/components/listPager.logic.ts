/** Pure paging maths for the provenance lists (synced, error, orphaned). */
export interface PagerState {
  visible: boolean;
  label: string;
  canPrevious: boolean;
  canNext: boolean;
  previousOffset: number;
  nextOffset: number;
}

export function computePagerState({
  offset,
  shown,
  total,
  pageSize,
}: {
  offset: number;
  shown: number;
  total: number;
  pageSize: number;
}): PagerState {
  return {
    visible: total > pageSize,
    label: `${offset + 1}-${offset + shown} of ${total}`,
    canPrevious: offset > 0,
    canNext: offset + pageSize < total,
    previousOffset: Math.max(0, offset - pageSize),
    nextOffset: offset + pageSize,
  };
}

/**
 * After the last entry of the last page is removed the page comes back empty
 * while entries remain on earlier pages. Returns the offset to step back to,
 * or `undefined` when no correction is needed.
 */
export function offsetAfterEmptyPage({
  offset,
  shown,
  total,
  pageSize,
}: {
  offset: number;
  shown: number;
  total: number;
  pageSize: number;
}): number | undefined {
  if (offset > 0 && shown === 0 && total > 0) {
    return Math.max(0, offset - pageSize);
  }
  return undefined;
}
