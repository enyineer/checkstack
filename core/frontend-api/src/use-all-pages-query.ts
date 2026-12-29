import { collectAllPages } from "@checkstack/common";
import type { GatedRead } from "./gated-read";
import type { ProcedureWithMeta } from "@checkstack/common";
import { useQueryClient } from "@tanstack/react-query";
import { cachedReadOf } from "./cached-read";
import { useGatedCustomQuery } from "./orpc-query";
import type { CachedRead } from "./query-types";

/** Every row of a paginated list, as read by {@link useAllPagesQuery}. */
export interface AllPagesData<TItem> {
  items: TItem[];
  /** The server's count of rows matching the filters. */
  total: number;
  /** True when the list was longer than the safety cap and rows were left out. */
  truncated: boolean;
}

const allPagesKey = ({
  pluginId,
  name,
  filters,
}: {
  pluginId: string;
  name: string;
  filters: Record<string, unknown>;
}) => [[pluginId, name], { type: "all-pages", input: filters }] as const;

/**
 * The cached answer of a {@link useAllPagesQuery} with the same `pluginId`,
 * `name` and `filters`, to update it before the server confirms a write (the
 * `useCachedRead` of a procedure, for a list read page by page).
 */
export function useCachedAllPages<TItem>(input: {
  pluginId: string;
  name: string;
  filters: Record<string, unknown>;
}): CachedRead<AllPagesData<TItem>> {
  return cachedReadOf<AllPagesData<TItem>>({
    queryClient: useQueryClient(),
    queryKey: allPagesKey(input),
  });
}

/**
 * Read EVERY page of a canonical `{ limit, offset }` / `{ items, total }` list
 * as one gate-fused read, for a surface that works over the whole set
 * client-side (a searchable table, a mention picker, a per-system tab badge).
 * It never drops rows silently: `truncated` is set when the safety cap is hit,
 * so the UI can say so.
 *
 * The gate is the list procedure's own (checked with `filters`), so the read
 * never fires for a caller who may not list; the result is a {@link GatedRead}.
 * The query key starts with `[[pluginId, procedure]]`, so the plugin's
 * mutations (which invalidate `[[pluginId]]`) refresh it like any other query.
 *
 * @example
 * ```tsx
 * const client = usePluginClient(IncidentApi);
 * const incidents = useAllPagesQuery({
 *   pluginId: IncidentApi.pluginId,
 *   query: client.listIncidents,
 *   name: "listIncidents",
 *   filters: { includeResolved: true },
 * });
 * ```
 */
export function useAllPagesQuery<
  TFilters extends Record<string, unknown>,
  TItem,
>({
  pluginId,
  name,
  query,
  filters,
  enabled,
  keepPrevious,
}: {
  pluginId: string;
  /** The procedure name, part of the cache key. */
  name: string;
  /** The list procedure of the plugin client (`client.listIncidents`). */
  query: {
    procedure: ProcedureWithMeta;
    call: (
      input: TFilters & { limit: number; offset: number },
    ) => Promise<{ items: TItem[]; total: number }>;
  };
  /** Everything except `limit`/`offset`; part of the cache key and the gate input. */
  filters: TFilters;
  enabled?: boolean;
  /**
   * Keep showing the previous filters' rows while new ones load, so toggling a
   * filter does not blank the page (and unmount the control just clicked).
   */
  keepPrevious?: boolean;
}): GatedRead<AllPagesData<TItem>> {
  return useGatedCustomQuery({
    reads: query.procedure,
    gateInput: filters,
    queryKey: allPagesKey({ pluginId, name, filters }),
    queryFn: () =>
      collectAllPages({
        fetchPage: ({ limit, offset }) => query.call({ ...filters, limit, offset }),
      }),
    enabled,
    keepPrevious,
  });
}
