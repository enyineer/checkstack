/** Runs fetched per "Load more" step on the global runs list. */
export const RUNS_PAGE_SIZE = 50;

/** `listRuns` accepts at most this many rows per call. */
export const RUNS_MAX_LIMIT = 200;

/**
 * The next `limit` for "Load more", or `undefined` when every run is shown or
 * the list already fetches the most `listRuns` allows in one call.
 */
export function nextRunsLimit({
  limit,
  total,
}: {
  limit: number;
  total: number;
}): number | undefined {
  if (total <= limit || limit >= RUNS_MAX_LIMIT) return undefined;
  return Math.min(limit + RUNS_PAGE_SIZE, RUNS_MAX_LIMIT);
}
