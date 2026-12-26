/** Results shown per page of the grant picker. */
export const GRANT_SEARCH_PAGE_SIZE = 20;

/**
 * One page of the grant picker from a grant search: resources the team
 * already holds are left out BEFORE paging, so a page is never short because
 * of them.
 */
export function grantSearchPage({
  results,
  excludeIds,
  offset,
}: {
  results: ReadonlyArray<{ id: string; name: string }>;
  excludeIds: ReadonlySet<string>;
  offset: number;
}): { items: Array<{ id: string; name: string }>; hasMore: boolean } {
  const available = results.filter((result) => !excludeIds.has(result.id));
  return {
    items: available.slice(offset, offset + GRANT_SEARCH_PAGE_SIZE),
    hasMore: available.length > offset + GRANT_SEARCH_PAGE_SIZE,
  };
}
