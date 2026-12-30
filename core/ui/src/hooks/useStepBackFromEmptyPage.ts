import { useEffect } from "react";

/** The page to show when `page` came back empty: the last one that has items. */
export function pageBeforeEmptyPage({
  page,
  total,
  pageSize,
}: {
  page: number;
  /** Null when the list cannot be counted: step back one page at a time. */
  total: number | null;
  pageSize: number;
}): number {
  const last = total === null ? page - 1 : Math.ceil(total / pageSize);
  return Math.max(1, Math.min(page - 1, last));
}

/**
 * A list that shrank while the user was on a later page leaves that page empty.
 * Go back to a page with items instead of showing "nothing here" without a
 * pager.
 */
export function useStepBackFromEmptyPage({
  isEmptyLaterPage,
  page,
  total,
  pageSize,
  onPageChange,
}: {
  isEmptyLaterPage: boolean;
  page: number;
  total: number | null;
  pageSize: number;
  onPageChange: (page: number) => void;
}): void {
  useEffect(() => {
    if (!isEmptyLaterPage) return;
    onPageChange(pageBeforeEmptyPage({ page, total, pageSize }));
  }, [isEmptyLaterPage, page, total, pageSize, onPageChange]);
}
