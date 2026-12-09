import {
  MAX_COUNT_PER_COUNTER,
  MAX_COUNTERS_PER_BATCH,
  MAX_REACH_MS,
  normalizeSearchTerm,
  notFoundPathPattern,
  type FindabilityCounter,
  type FindabilityMetric,
} from "@checkstack/navigation-common";
import type { FindabilityEvent } from "@checkstack/frontend-api";

/** Leaving a page within this time counts as a quick exit (bounce). */
export const BOUNCE_MS = 10_000;

/** A palette choice is attributed to a navigation within this time. */
export const SEARCH_ATTRIBUTION_MS = 5000;

/** Route id used for Home (`/`), which the shell owns. */
export const HOME_ROUTE_ID = "home";

interface PageVisit {
  routeId: string;
  pathname: string;
  arrivedAt: number;
  notFound: boolean;
  emptyState: boolean;
}

/**
 * Client-side aggregator for findability telemetry. Pure (time is passed in),
 * so the whole classification is unit-tested. It turns navigations and
 * {@link FindabilityEvent}s into COUNTERS; nothing per user, per session or
 * per click leaves the browser - only `drain()`'s summed counters.
 */
export class FindabilityTracker {
  private readonly counters = new Map<string, FindabilityCounter>();
  private current: PageVisit | undefined;
  private previousPathname: string | undefined;
  private readonly reachedSinceStart = new Set<string>();
  private homeAt: number | undefined;
  private readonly reachedSinceHome = new Set<string>();
  private pendingSearch: { at: number; term: string } | undefined;
  /** Page events that arrived before the navigation to their path. */
  private early: { pathname: string; type: FindabilityEvent["type"] }[] = [];
  private readonly startedAt: number;
  private readonly recordSearchTerms: boolean;

  constructor({
    startedAt,
    recordSearchTerms,
  }: {
    startedAt: number;
    recordSearchTerms: boolean;
  }) {
    this.startedAt = startedAt;
    this.recordSearchTerms = recordSearchTerms;
  }

  /** The app moved to `pathname` (`routeId` empty when no route matched). */
  onNavigate({
    routeId,
    pathname,
    isBack,
    at,
  }: {
    routeId: string;
    pathname: string;
    isBack: boolean;
    at: number;
  }): void {
    const previous = this.current;
    if (previous?.pathname === pathname) {
      // Same page; its route resolved late (plugins were still loading).
      if (previous.routeId === "" && routeId !== "" && !previous.notFound) {
        previous.routeId = routeId;
        this.add({ metric: "page_view", routeId });
      }
      return;
    }
    const isFirstPage = previous === undefined;

    if (previous) this.classifyExit({ previous, pathname, isBack, at });
    this.previousPathname = previous?.pathname;
    this.current = {
      routeId,
      pathname,
      arrivedAt: at,
      notFound: false,
      emptyState: false,
    };

    if (routeId !== "") this.add({ metric: "page_view", routeId });

    if (this.pendingSearch && at - this.pendingSearch.at <= SEARCH_ATTRIBUTION_MS) {
      this.add({
        metric: "search_navigate",
        routeId,
        bucket: this.pendingSearch.term,
      });
    }
    this.pendingSearch = undefined;

    this.recordReach({ routeId, at, isFirstPage });

    const early = this.early.filter((event) => event.pathname === pathname);
    this.early = [];
    for (const event of early) this.applyPageEvent(event.type);
  }

  /** A findability event arrived while the browser was at `pathname`. */
  onEvent({
    event,
    pathname,
    at,
  }: {
    event: FindabilityEvent;
    pathname: string;
    at: number;
  }): void {
    switch (event.type) {
      case "search.selected": {
        this.pendingSearch = { at, term: this.term(event.query) };
        return;
      }
      case "search.abandoned": {
        this.add({
          metric:
            event.resultCount === 0 ? "search_zero_results" : "search_abandoned",
          routeId: this.current?.routeId ?? "",
          bucket: this.term(event.query),
        });
        return;
      }
      case "page.notFound":
      case "page.emptyState": {
        if (this.current?.pathname === pathname) {
          this.applyPageEvent(event.type);
        } else {
          // Rendered before the recorder saw the navigation (effect order).
          this.early.push({ pathname, type: event.type });
          if (this.early.length > 20) this.early.shift();
        }
        return;
      }
      case "page.legacyRedirect": {
        // Counted by usage reporting; not a findability signal.
        return;
      }
    }
  }

  /** Take up to `max` summed counters (the rest stay for the next drain). */
  drain({ max = MAX_COUNTERS_PER_BATCH }: { max?: number } = {}): FindabilityCounter[] {
    const out: FindabilityCounter[] = [];
    for (const [key, counter] of this.counters) {
      if (out.length >= max) break;
      out.push(counter);
      this.counters.delete(key);
    }
    return out;
  }

  /** Whether anything is waiting to be sent. */
  get pending(): number {
    return this.counters.size;
  }

  private classifyExit({
    previous,
    pathname,
    isBack,
    at,
  }: {
    previous: PageVisit;
    pathname: string;
    isBack: boolean;
    at: number;
  }): void {
    if (previous.notFound || at - previous.arrivedAt >= BOUNCE_MS) return;
    if (isBack && pathname === this.previousPathname) {
      this.add({ metric: "dead_end_bounce", routeId: previous.routeId });
    } else if (previous.emptyState) {
      this.add({ metric: "dead_end_empty", routeId: previous.routeId });
    }
  }

  private applyPageEvent(type: FindabilityEvent["type"]): void {
    const current = this.current;
    if (!current) return;
    if (type === "page.notFound" && !current.notFound) {
      current.notFound = true;
      this.add({
        metric: "dead_end_not_found",
        routeId: current.routeId,
        bucket:
          current.routeId === ""
            ? notFoundPathPattern({ pathname: current.pathname })
            : "",
      });
    } else if (type === "page.emptyState") {
      current.emptyState = true;
    }
  }

  private recordReach({
    routeId,
    at,
    isFirstPage,
  }: {
    routeId: string;
    at: number;
    isFirstPage: boolean;
  }): void {
    if (routeId === HOME_ROUTE_ID) {
      this.homeAt = at;
      this.reachedSinceHome.clear();
      return;
    }
    if (routeId === "") return;
    // The page the app was opened on was reached directly (a bookmark or a
    // link), not found by navigating: it would only drag averages to zero.
    if (!isFirstPage && !this.reachedSinceStart.has(routeId)) {
      this.addTimed({ metric: "reach_from_start", routeId, ms: at - this.startedAt });
    }
    this.reachedSinceStart.add(routeId);
    if (this.homeAt !== undefined && !this.reachedSinceHome.has(routeId)) {
      this.addTimed({ metric: "reach_from_home", routeId, ms: at - this.homeAt });
      this.reachedSinceHome.add(routeId);
    }
  }

  private term(query: string): string {
    return this.recordSearchTerms ? normalizeSearchTerm({ query }) : "";
  }

  private addTimed({
    metric,
    routeId,
    ms,
  }: {
    metric: FindabilityMetric;
    routeId: string;
    ms: number;
  }): void {
    if (ms < 0 || ms > MAX_REACH_MS) return;
    this.add({ metric, routeId, ms: Math.round(ms) });
  }

  private add({
    metric,
    routeId,
    bucket = "",
    ms = 0,
  }: {
    metric: FindabilityMetric;
    routeId: string;
    bucket?: string;
    ms?: number;
  }): void {
    const key = `${metric}\u0000${routeId}\u0000${bucket}`;
    const existing = this.counters.get(key);
    if (existing) {
      if (existing.count >= MAX_COUNT_PER_COUNTER) return;
      existing.count += 1;
      existing.totalMs += ms;
    } else {
      this.counters.set(key, { metric, routeId, bucket, count: 1, totalMs: ms });
    }
  }
}

/** Route id for findability counters: the matched route, Home, or empty. */
export function findabilityRouteId({
  matchedRouteId,
  pathname,
}: {
  matchedRouteId: string | undefined;
  pathname: string;
}): string {
  if (matchedRouteId !== undefined) return matchedRouteId;
  return pathname === "/" ? HOME_ROUTE_ID : "";
}
