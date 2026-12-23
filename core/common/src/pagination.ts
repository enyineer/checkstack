import { z } from "zod";

/**
 * Canonical pagination input schema for RPC procedures.
 *
 * This is the single source of truth for paginated list inputs across
 * the platform. Domain-specific extras (e.g. `unreadOnly` on
 * notifications) must compose with `.extend({...})` — do NOT redefine
 * the base fields.
 *
 * @example
 * ```typescript
 * import { PaginationInput, PaginatedResult } from "@checkstack/common";
 *
 * const ListNotificationsInput = PaginationInput.extend({
 *   unreadOnly: z.boolean().default(false),
 * });
 *
 * const ListNotificationsOutput = PaginatedResult(NotificationSchema);
 * ```
 */
export const PaginationInput = z.object({
  /** Number of items per page (1-100). */
  limit: z.number().int().min(1).max(100).default(20),
  /** Number of items to skip from the start of the result set. */
  offset: z.number().int().min(0).default(0),
});

export type PaginationInput = z.infer<typeof PaginationInput>;

/**
 * Canonical paginated response factory.
 *
 * Wraps an item schema in the standard `{ items, total, limit, offset }`
 * shape. The echoed `limit` / `offset` mirror what the server actually
 * applied so clients can render correct pagination controls even when
 * defaults were used.
 *
 * @example
 * ```typescript
 * // In a contract:
 * listStations: proc({
 *   userType: "user",
 *   access: [stationAccess.rules.read],
 *   instanceAccess: { by: "listFilter", outputKey: "items" },
 *   ai: { label: "List stations", effect: "read", description: "List the stations." },
 * })
 *   .input(PaginationInput)
 *   .output(PaginatedResult(StationSchema));
 *
 * // Returns: { items: Station[], total: number, limit: number, offset: number }
 * ```
 */
export const PaginatedResult = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.object({
    items: z.array(itemSchema),
    total: z.number().int().min(0),
    limit: z.number().int(),
    offset: z.number().int(),
  });

/** Page size used by {@link collectAllPages} (the platform maximum). */
const COLLECT_PAGE_SIZE = 100;

/**
 * Read EVERY page of a canonical paginated list, for an internal consumer that
 * genuinely needs the whole set (a status-page widget, a dashboard snapshot, an
 * options resolver). Pages until `total` rows are collected or a page comes
 * back empty, so it never silently drops rows. `maxItems` bounds a runaway
 * list: when it is hit, `truncated` is `true` and `total` still reports the
 * real size so the caller can say so instead of pretending the list is whole.
 *
 * @example
 * ```typescript
 * const incidents = rpcClient.forPlugin(IncidentApi);
 * const { items } = await collectAllPages({
 *   fetchPage: ({ limit, offset }) =>
 *     incidents.listIncidents({ includeResolved: true, limit, offset }),
 * });
 * ```
 */
export async function collectAllPages<T>({
  fetchPage,
  maxItems = 10_000,
}: {
  fetchPage: (params: {
    limit: number;
    offset: number;
  }) => Promise<{ items: T[]; total: number }>;
  maxItems?: number;
}): Promise<{ items: T[]; total: number; truncated: boolean }> {
  const items: T[] = [];
  let total = 0;
  while (items.length < maxItems) {
    const page = await fetchPage({
      limit: COLLECT_PAGE_SIZE,
      offset: items.length,
    });
    total = page.total;
    if (page.items.length === 0) break;
    items.push(...page.items);
    if (items.length >= total) break;
  }
  return { items, total, truncated: items.length < total };
}
