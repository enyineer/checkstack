import type { QueryClient } from "@tanstack/react-query";
import {
  PLUGIN_SIGNAL_SCOPE,
  SIGNAL_SCOPE_META_KEY,
} from "@checkstack/signal-common/host";
import type { QueryClient } from "@tanstack/react-query";

/**
 * What a signal invalidates, for the {@link SignalAutoInvalidator}. Extracted from the
 * React component so the "which queries should this signal invalidate?" rules
 * are unit-testable without a DOM or a live query cache.
 *
 * The scoping is opt-in and backward compatible: a signal without a
 * `resourceKey` (every existing signal) invalidates the whole owning plugin's
 * cache exactly as before. Only a signal that declares a `resourceKey` AND
 * yields an id from its payload narrows invalidation to the matching resource.
 */

/**
 * A resolved invalidation target for a single received signal.
 *
 * - `resourceId: undefined` => blanket: invalidate the whole `[[pluginId]]`
 *   cache (legacy behavior; used by every resource-agnostic signal).
 * - `resourceId: string` => resource-scoped: invalidate only the queries whose
 *   key contains that id, plus queries that opted into whole-plugin refresh.
 */
export interface InvalidationTarget {
  pluginId: string;
  resourceId?: string;
}

/**
 * The resource id a received signal scopes to: the `resourceKey` the backend
 * put in the envelope, or `undefined` (plugin-wide) when it sent none or an
 * empty one.
 */
export function resolveEnvelopeResourceId({
  resourceKey,
}: {
  resourceKey: string | undefined;
}): string | undefined {
  return typeof resourceKey === "string" && resourceKey.length > 0
    ? resourceKey
    : undefined;
}

/**
 * The coalescer key for an invalidation target. Blanket and each distinct
 * resource get their OWN bucket so a burst for stream A and a burst for stream
 * B neither collapse into one another nor degrade into a blanket invalidation.
 * The NUL separator can never appear in a pluginId or a resource id, so the
 * concatenation is unambiguous.
 */
export function invalidationBucketKey({
  pluginId,
  resourceId,
}: InvalidationTarget): string {
  return resourceId === undefined
    ? pluginId
    : `${pluginId}\u0000${resourceId}`;
}

/**
 * Minimal view of a cached query the resource-scope predicate needs. Mirrors
 * the fields TanStack's `Query` exposes (`queryHash`, `meta`) so production can
 * pass the live query straight through and tests can pass plain objects.
 */
export interface QueryScopeView {
  /**
   * TanStack's stable, deterministically-serialized query key (sorted object
   * keys). oRPC keys embed the procedure input, so a detail query's hash
   * contains its `streamId`. Substring-matching the hash for the resource id is
   * O(hash length) and needs no per-query re-serialization.
   */
  queryHash: string;
  meta?: Record<string, unknown> | undefined;
}

/** A UUID anywhere in a serialized query key. */
const UUID_PATTERN =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Whether a single query should be invalidated by a resource-scoped signal.
 *
 * True when ANY of:
 *  - the query's serialized key contains the resource id (a detail query of
 *    that resource);
 *  - the query's key names NO resource at all (no UUID in its input): a list or
 *    summary query, which must refresh on any resource's activity. This is
 *    inferred, so a list page needs no opt-in and forgetting one cannot leave
 *    it stale;
 *  - the query opted into whole-plugin refresh via
 *    `meta: { signalScope: "plugin" }` (a list that IS filtered by some id).
 *
 * A query bound to a DIFFERENT resource (its key holds another id) is left
 * alone: stream A's detail page does not refetch when stream B ingests.
 *
 * The id is matched as a substring of the query hash. Resource ids are UUIDs
 * (36 chars, hyphenated), so an accidental collision with an unrelated key
 * segment is negligible; a false positive would only cause one extra harmless
 * refetch, never a missed one. This is deliberately biased toward
 * over-invalidation being safe and under-invalidation being the only real bug.
 */
export function queryMatchesResource({
  query,
  resourceId,
}: {
  query: QueryScopeView;
  resourceId: string;
}): boolean {
  if (query.meta?.[SIGNAL_SCOPE_META_KEY] === PLUGIN_SIGNAL_SCOPE) return true;
  if (query.queryHash.includes(resourceId)) return true;
  return !UUID_PATTERN.test(query.queryHash);
}

/**
 * The plugins whose data the cache holds. A plugin query is keyed
 * `[[pluginId, ...], ...]`; other queries belong to no plugin and no signal.
 */
export function pluginIdsInCache({
  queryClient,
}: {
  queryClient: Pick<QueryClient, "getQueryCache">;
}): string[] {
  const ids = new Set<string>();
  for (const { queryKey } of queryClient.getQueryCache().getAll()) {
    const [path] = queryKey;
    const pluginId: unknown = Array.isArray(path) ? path[0] : undefined;
    if (typeof pluginId === "string") ids.add(pluginId);
  }
  return [...ids];
}

/**
 * Refresh the queries of `target`. A running refetch is not canceled: signals
 * can arrive for hours, faster than a slow read answers, and canceling would
 * keep that read from ever finishing. The app's query client asks it once more
 * after its answer, which may be older than the signal.
 */
export function invalidateTarget({
  queryClient,
  target: { pluginId, resourceId },
}: {
  queryClient: Pick<QueryClient, "invalidateQueries">;
  target: InvalidationTarget;
}): Promise<void> {
  return queryClient.invalidateQueries(
    {
      queryKey: [[pluginId]],
      ...(resourceId !== undefined && {
        predicate: (query) =>
          queryMatchesResource({
            query: { queryHash: query.queryHash, meta: query.meta },
            resourceId,
          }),
      }),
    },
    { cancelRefetch: false },
  );
}
