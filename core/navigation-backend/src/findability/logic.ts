import {
  MAX_BUCKET_LENGTH,
  MAX_COUNT_PER_COUNTER,
  MAX_REACH_MS,
  SEARCH_TERM_METRICS,
  TIMED_METRICS,
  normalizeSearchTerm,
  notFoundPathPattern,
  type FindabilityCounter,
  type FindabilityMetric,
  type FindabilityReport,
} from "@checkstack/navigation-common";

/** One stored aggregate (a day's row, or rows summed over days). */
export interface FindabilityRow {
  metric: string;
  routeId: string;
  bucket: string;
  count: number;
  totalMs: number;
}

/** How many entries each report list returns. */
export const REPORT_LIST_LIMIT = 20;

/** UTC calendar day (`YYYY-MM-DD`) of `now`. Pure. */
export function utcDay({ now }: { now: Date }): string {
  return now.toISOString().slice(0, 10);
}

/** First UTC day still inside a window of `days` days ending today. Pure. */
export function windowStartDay({
  now,
  days,
}: {
  now: Date;
  days: number;
}): string {
  const start = new Date(now);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  return utcDay({ now: start });
}

/**
 * Make a client batch safe to store. The server never trusts the client for
 * privacy: it re-normalizes every bucket, drops search terms unless the admin
 * keeps them, zeroes `totalMs` on untimed metrics, clamps timed sums, and
 * merges duplicates so one upsert per key is enough. Pure.
 */
export function sanitizeCounters({
  counters,
  recordSearchTerms,
}: {
  counters: readonly FindabilityCounter[];
  recordSearchTerms: boolean;
}): FindabilityRow[] {
  const merged = new Map<string, FindabilityRow>();
  for (const counter of counters) {
    const bucket = sanitizeBucket({
      metric: counter.metric,
      routeId: counter.routeId,
      bucket: counter.bucket,
      recordSearchTerms,
    });
    const totalMs = TIMED_METRICS.has(counter.metric)
      ? Math.min(counter.totalMs, MAX_REACH_MS * counter.count)
      : 0;
    const key = JSON.stringify([counter.metric, counter.routeId, bucket]);
    const existing = merged.get(key);
    if (existing) {
      existing.count = Math.min(
        existing.count + counter.count,
        MAX_COUNT_PER_COUNTER,
      );
      existing.totalMs += totalMs;
    } else {
      merged.set(key, {
        metric: counter.metric,
        routeId: counter.routeId,
        bucket,
        count: counter.count,
        totalMs,
      });
    }
  }
  return [...merged.values()];
}

function sanitizeBucket({
  metric,
  routeId,
  bucket,
  recordSearchTerms,
}: {
  metric: FindabilityMetric;
  routeId: string;
  bucket: string;
  recordSearchTerms: boolean;
}): string {
  if (SEARCH_TERM_METRICS.has(metric)) {
    return recordSearchTerms ? normalizeSearchTerm({ query: bucket }) : "";
  }
  if (metric === "dead_end_not_found" && routeId === "" && bucket !== "") {
    // Re-derive the coarse pattern so a crafted client cannot store a path.
    return notFoundPathPattern({ pathname: bucket }).slice(0, MAX_BUCKET_LENGTH);
  }
  return "";
}

function avg(ms: number, count: number): number | null {
  return count > 0 ? Math.round(ms / count) : null;
}

/** Sort comparator: by `count(item)` descending, then by route id. */
function byCountThenId<T extends { routeId: string }>(
  count: (item: T) => number,
): (a: T, b: T) => number {
  return (a, b) => count(b) - count(a) || (a.routeId < b.routeId ? -1 : 1);
}

interface DeadEndAcc {
  routeId: string;
  pathPattern: string;
  notFound: number;
  bounces: number;
  emptyStateExits: number;
}

interface ReachAcc {
  fromStartMs: number;
  fromStartCount: number;
  fromHomeMs: number;
  fromHomeCount: number;
}

/**
 * Build the admin report from aggregate rows summed over the window. Pure:
 * the store does the SUM, this ranks and shapes it.
 */
export function buildFindabilityReport({
  rows,
  enabled,
  since,
  limit = REPORT_LIST_LIMIT,
}: {
  rows: readonly FindabilityRow[];
  enabled: boolean;
  since: string;
  limit?: number;
}): FindabilityReport {
  const pageViews = new Map<string, number>();
  const deadEnds = new Map<string, DeadEndAcc>();
  const reach = new Map<string, ReachAcc>();
  const destinations = new Map<string, number>();
  const nowhere = new Map<string, { withoutResults: number; abandoned: number }>();
  const totals = {
    pageViews: 0,
    searchNavigations: 0,
    searchesAbandoned: 0,
    searchesWithoutResults: 0,
    deadEnds: 0,
  };

  const deadEnd = (row: FindabilityRow): DeadEndAcc => {
    const pathPattern = row.metric === "dead_end_not_found" ? row.bucket : "";
    const key = `${row.routeId}\u0000${pathPattern}`;
    let acc = deadEnds.get(key);
    if (!acc) {
      acc = {
        routeId: row.routeId,
        pathPattern,
        notFound: 0,
        bounces: 0,
        emptyStateExits: 0,
      };
      deadEnds.set(key, acc);
    }
    return acc;
  };
  const reachOf = (routeId: string): ReachAcc => {
    let acc = reach.get(routeId);
    if (!acc) {
      acc = { fromStartMs: 0, fromStartCount: 0, fromHomeMs: 0, fromHomeCount: 0 };
      reach.set(routeId, acc);
    }
    return acc;
  };
  const nowhereOf = (term: string) => {
    let acc = nowhere.get(term);
    if (!acc) {
      acc = { withoutResults: 0, abandoned: 0 };
      nowhere.set(term, acc);
    }
    return acc;
  };

  for (const row of rows) {
    switch (row.metric) {
      case "page_view": {
        totals.pageViews += row.count;
        pageViews.set(row.routeId, (pageViews.get(row.routeId) ?? 0) + row.count);
        break;
      }
      case "search_navigate": {
        totals.searchNavigations += row.count;
        destinations.set(
          row.routeId,
          (destinations.get(row.routeId) ?? 0) + row.count,
        );
        break;
      }
      case "search_abandoned": {
        totals.searchesAbandoned += row.count;
        nowhereOf(row.bucket).abandoned += row.count;
        break;
      }
      case "search_zero_results": {
        totals.searchesWithoutResults += row.count;
        nowhereOf(row.bucket).withoutResults += row.count;
        break;
      }
      case "dead_end_not_found": {
        totals.deadEnds += row.count;
        deadEnd(row).notFound += row.count;
        break;
      }
      case "dead_end_bounce": {
        totals.deadEnds += row.count;
        deadEnd(row).bounces += row.count;
        break;
      }
      case "dead_end_empty": {
        totals.deadEnds += row.count;
        deadEnd(row).emptyStateExits += row.count;
        break;
      }
      case "reach_from_start": {
        const acc = reachOf(row.routeId);
        acc.fromStartMs += row.totalMs;
        acc.fromStartCount += row.count;
        break;
      }
      case "reach_from_home": {
        const acc = reachOf(row.routeId);
        acc.fromHomeMs += row.totalMs;
        acc.fromHomeCount += row.count;
        break;
      }
      default: {
        // Unknown metric (e.g. from a newer client): ignored.
        break;
      }
    }
  }

  return {
    enabled,
    since,
    totals,
    deadEnds: [...deadEnds.values()]
      .map((acc) => ({
        ...acc,
        total: acc.notFound + acc.bounces + acc.emptyStateExits,
        pageViews: pageViews.get(acc.routeId) ?? 0,
      }))
      .toSorted(byCountThenId((item) => item.total))
      .slice(0, limit),
    slowestToReach: [...reach.entries()]
      .map(([routeId, acc]) => ({
        routeId,
        avgMsFromStart: avg(acc.fromStartMs, acc.fromStartCount),
        samplesFromStart: acc.fromStartCount,
        avgMsFromHome: avg(acc.fromHomeMs, acc.fromHomeCount),
        samplesFromHome: acc.fromHomeCount,
      }))
      .toSorted(
        byCountThenId(
          (item) => item.avgMsFromHome ?? item.avgMsFromStart ?? 0,
        ),
      )
      .slice(0, limit),
    searchDestinations: [...destinations.entries()]
      .map(([routeId, count]) => ({ routeId, count }))
      .toSorted(byCountThenId((item) => item.count))
      .slice(0, limit),
    searchesLedNowhere: [...nowhere.entries()]
      .map(([term, acc]) => ({ term, ...acc }))
      .toSorted(
        (a, b) =>
          b.withoutResults + b.abandoned - (a.withoutResults + a.abandoned) ||
          (a.term < b.term ? -1 : 1),
      )
      .slice(0, limit),
  };
}
