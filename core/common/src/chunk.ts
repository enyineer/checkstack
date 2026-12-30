/** Split `items` into consecutive groups of at most `size`. */
export function chunk<T>({
  items,
  size,
}: {
  items: readonly T[];
  size: number;
}): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

/** The most ids one bulk procedure call accepts. */
const BULK_ID_LIMIT = 200;

/**
 * Run a bulk action over any number of ids, `BULK_ID_LIMIT` per call, and merge
 * the per-id results. When the first call fails nothing happened and the error
 * is thrown; after that, the ids of a failed call are reported as `error`.
 */
export async function runBulkAction<TResult>({
  ids,
  run,
}: {
  ids: readonly string[];
  run: (batch: string[]) => Promise<{ results: readonly TResult[] }>;
}): Promise<{ results: Array<TResult | { id: string; status: "error" }> }> {
  const results: Array<TResult | { id: string; status: "error" }> = [];
  for (const [index, batch] of chunk({
    items: ids,
    size: BULK_ID_LIMIT,
  }).entries()) {
    try {
      const answer = await run(batch);
      results.push(...answer.results);
    } catch (error) {
      if (index === 0) throw error;
      results.push(...batch.map((id) => ({ id, status: "error" as const })));
    }
  }
  return { results };
}
