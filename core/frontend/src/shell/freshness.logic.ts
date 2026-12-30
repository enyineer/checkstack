import { isRefusal } from "@checkstack/frontend-api";
import { queryScopeOf } from "@checkstack/frontend-api/host";
import type { FreshnessMode } from "@checkstack/ui";

/** What the top bar's freshness marker shows. */
export interface FreshnessState {
  mode: FreshnessMode;
  updatedAt?: Date;
  pausedAt?: Date;
}

/** What the page's own reads say about the page. */
export interface PageReads {
  /** When the oldest data on the page was loaded: how old the screen can be. */
  oldestAt: Date | undefined;
  /** Some read the page uses now ended in an error. */
  failed: boolean;
}

/**
 * Derive the freshness marker from the realtime connection, the page's own
 * reads and the global scope's pause.
 *  - a read of the page failed -> failed, whatever else holds: "Live" above a
 *    page that did not load is a lie;
 *  - paused (explicit pause or an absolute range) -> "Paused at <time>";
 *  - socket down -> stale, with the age of the page;
 *  - the socket is back but the page holds data from before -> still stale
 *    until it is loaded again, because changes may have been missed;
 *  - otherwise live.
 */
export function freshnessState({
  isConnected,
  reads,
  paused,
  reconnectedAt,
}: {
  isConnected: boolean;
  reads: PageReads;
  paused: { at: Date } | undefined;
  /** When the connection last came back, if it ever dropped. */
  reconnectedAt?: Date;
}): FreshnessState {
  if (reads.failed) return { mode: "failed" };
  if (paused !== undefined) return { mode: "paused", pausedAt: paused.at };
  const missed =
    reconnectedAt !== undefined &&
    reads.oldestAt !== undefined &&
    reads.oldestAt < reconnectedAt;
  return {
    mode: isConnected && !missed ? "live" : "stale",
    updatedAt: reads.oldestAt,
  };
}

/** The slice of a cached query the marker looks at. */
export interface ObservedQuery {
  state: { status: string; dataUpdatedAt: number; error: unknown };
  observers: readonly {
    options: {
      enabled?: unknown;
      staleTime?: unknown;
      meta?: Readonly<Record<string, unknown>>;
    };
  }[];
}

/** The scopes that read the query right now (a switched-off read does not count). */
function scopesOf(query: ObservedQuery): Set<string> {
  return new Set(
    query.observers
      .filter((observer) => observer.options.enabled !== false)
      .map((observer) => queryScopeOf(observer.options.meta)),
  );
}

/** Data that is loaded once on purpose (a list of names) has no age to show. */
function neverGoesStale(query: ObservedQuery): boolean {
  return query.observers.every(
    (observer) => observer.options.staleTime === Number.POSITIVE_INFINITY,
  );
}

/** A query of the current page that failed: what "Try again" loads again. */
export function isFailedPageQuery(query: ObservedQuery): boolean {
  return (
    query.state.status === "error" &&
    // "No access" and "not found" are answers: the page shows them itself.
    !isRefusal(query.state.error) &&
    scopesOf(query).has("page")
  );
}

/**
 * Read the page's state off the query cache. Only queries the page observes
 * NOW count: the cache still holds the pages before it. A query the shell reads
 * too (a count in the sidebar) says nothing about the age of the page.
 */
export function readPageQueries({
  queries,
}: {
  queries: readonly ObservedQuery[];
}): PageReads {
  let oldest = Number.POSITIVE_INFINITY;
  let failed = false;
  for (const query of queries) {
    if (isFailedPageQuery(query)) failed = true;
    const scopes = scopesOf(query);
    if (!scopes.has("page") || scopes.has("shell") || neverGoesStale(query)) continue;
    const { dataUpdatedAt } = query.state;
    if (dataUpdatedAt > 0) oldest = Math.min(oldest, dataUpdatedAt);
  }
  return {
    oldestAt: Number.isFinite(oldest) ? new Date(oldest) : undefined,
    failed,
  };
}
