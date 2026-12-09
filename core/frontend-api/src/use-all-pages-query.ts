import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { collectAllPages } from "@checkstack/common";

/** Every row of a paginated list, as read by {@link useAllPagesQuery}. */
export interface AllPagesData<TItem> {
  items: TItem[];
  /** The server's count of rows matching the filters. */
  total: number;
  /** True when the list was longer than the safety cap and rows were left out. */
  truncated: boolean;
}

/**
 * Read EVERY page of a canonical `{ limit, offset }` / `{ items, total }` list
 * as one query, for a surface that works over the whole set client-side (a
 * searchable table, a mention picker, a per-system tab badge). It never drops
 * rows silently: `truncated` is set when the safety cap is hit, so the UI can
 * say so.
 *
 * The query key starts with `[[pluginId, procedure]]`, so the plugin's
 * mutations (which invalidate `[[pluginId]]`) refresh it like any other query.
 *
 * @example
 * ```tsx
 * const client = usePluginClient(IncidentApi);
 * const { data } = useAllPagesQuery({
 *   pluginId: IncidentApi.pluginId,
 *   procedure: "listIncidents",
 *   filters: { includeResolved: true },
 *   fetchPage: ({ limit, offset }) =>
 *     client.listIncidents.call({ includeResolved: true, limit, offset }),
 * });
 * ```
 */
export function useAllPagesQuery<TItem>({
  pluginId,
  procedure,
  filters,
  fetchPage,
  enabled,
}: {
  pluginId: string;
  procedure: string;
  /** Everything except `limit`/`offset`; part of the cache key. */
  filters: Record<string, unknown>;
  fetchPage: (params: {
    limit: number;
    offset: number;
  }) => Promise<{ items: TItem[]; total: number }>;
  enabled?: boolean;
}): UseQueryResult<AllPagesData<TItem>, Error> {
  return useQuery({
    queryKey: [[pluginId, procedure], { type: "all-pages", input: filters }],
    queryFn: () => collectAllPages({ fetchPage }),
    enabled,
  });
}
