/**
 * Default hard cap on rows scanned while filling a readable page. Bounds the
 * work a caller with (almost) no grants can trigger.
 */
export const DEFAULT_FILL_READABLE_PAGE_MAX_SCANNED = 2000;

/** Smallest batch size used when scanning for readable rows. */
const MIN_BATCH_SIZE = 50;

/**
 * Collect up to `limit` READABLE rows from an ordered, offset-paginated source.
 *
 * A SQL `LIMIT` that runs before the `listKey` authorization post-filter can
 * leave a team-scoped caller with fewer than `limit` rows even though more
 * readable rows exist further down. This helper fetches batches
 * (`max(limit, 50)` rows), keeps only the rows `filterReadableIds` accepts
 * (preserving source order), and stops when it has `limit` rows, a batch comes
 * back short (source exhausted), or `maxScanned` rows have been inspected.
 *
 * It is an optimization on top of the platform post-filter (see
 * `RpcContext.listAccess`), never a replacement: it only ever narrows, and a
 * row is returned only if `filterReadableIds` accepted its id.
 */
export async function fillReadablePage<TRow extends { id: string }>({
  limit,
  fetchBatch,
  filterReadableIds,
  maxScanned = DEFAULT_FILL_READABLE_PAGE_MAX_SCANNED,
}: {
  limit: number;
  fetchBatch: (params: { offset: number; size: number }) => Promise<TRow[]>;
  filterReadableIds: (params: { ids: string[] }) => Promise<string[]>;
  maxScanned?: number;
}): Promise<TRow[]> {
  if (limit <= 0) return [];
  const size = Math.max(limit, MIN_BATCH_SIZE);
  const readable: TRow[] = [];
  let offset = 0;

  while (readable.length < limit && offset < maxScanned) {
    // Never scan past the cap, even mid-batch.
    const batchSize = Math.min(size, maxScanned - offset);
    const batch = await fetchBatch({ offset, size: batchSize });
    if (batch.length > 0) {
      const allowed = new Set(
        await filterReadableIds({ ids: batch.map((row) => row.id) }),
      );
      for (const row of batch) {
        if (allowed.has(row.id)) {
          readable.push(row);
          if (readable.length >= limit) break;
        }
      }
    }
    if (batch.length < batchSize) break;
    offset += batch.length;
  }

  return readable;
}

/** Ids sent to `filterReadableIds` per call, so one request stays bounded. */
const READABLE_FILTER_CHUNK = 1000;

/**
 * One exact page of READABLE rows plus the exact readable `total`, for a
 * paginated list guarded by `listKey`.
 *
 * Offset pagination over a post-filtered list needs the readable set, not the
 * raw one: a SQL `LIMIT/OFFSET` before the filter returns short pages and a
 * wrong `total`. This helper takes the ORDERED ids of every row matching the
 * list filters (an id-only query, cheap even for large tables), keeps the
 * readable ones (chunked through `filterReadableIds`, order preserved), reports
 * their count as `total`, and loads only the requested slice of rows.
 *
 * Like {@link fillReadablePage} it is an optimization over the platform
 * post-filter, never a replacement: it only ever narrows.
 */
export async function readableIdPage<TRow extends { id: string }>({
  limit,
  offset,
  listOrderedIds,
  filterReadableIds,
  loadRows,
}: {
  limit: number;
  offset: number;
  /** Ids of every row matching the list filters, in the list's sort order. */
  listOrderedIds: () => Promise<string[]>;
  filterReadableIds: (params: { ids: string[] }) => Promise<string[]>;
  /** Rows for the page's ids. Order does not matter; missing ids are skipped. */
  loadRows: (params: { ids: string[] }) => Promise<TRow[]>;
}): Promise<{ items: TRow[]; total: number }> {
  const ordered = await listOrderedIds();
  const readable = new Set<string>();
  for (let start = 0; start < ordered.length; start += READABLE_FILTER_CHUNK) {
    const chunk = ordered.slice(start, start + READABLE_FILTER_CHUNK);
    for (const id of await filterReadableIds({ ids: chunk })) readable.add(id);
  }
  const readableOrdered = ordered.filter((id) => readable.has(id));
  const pageIds = readableOrdered.slice(offset, offset + limit);
  if (pageIds.length === 0) return { items: [], total: readableOrdered.length };
  const rows = await loadRows({ ids: pageIds });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const items = pageIds.flatMap((id) => {
    const row = byId.get(id);
    return row ? [row] : [];
  });
  return { items, total: readableOrdered.length };
}
