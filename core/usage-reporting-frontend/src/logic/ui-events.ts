import { trimTrailingSlashes } from "@checkstack/common";
import {
  HOME_ROUTE_ID,
  isReportableRouteId,
  MAX_UI_COUNT,
  MAX_UI_ROUTE_ENTRIES,
  NAV_SOURCES,
  type NavSource,
  type RecordUiEventsInput,
} from "@checkstack/usage-reporting-common";

/** How often buffered counters are flushed (also on tab hide and unmount). */
export const UI_FLUSH_INTERVAL_MS = 60_000;

/**
 * The id a pathname is counted under: the registered route's id, or `home` for
 * the Home page. Home is rendered by the app shell itself (no plugin route is
 * registered for `/`), so it has no `<pluginId>.<routeName>` id and is named
 * explicitly; every other unmatched path stays uncounted.
 */
export function resolveCountedRouteId({
  matchedRouteId,
  pathname,
}: {
  matchedRouteId: string | undefined;
  pathname: string;
}): string | undefined {
  if (matchedRouteId !== undefined) return matchedRouteId;
  return trimTrailingSlashes(pathname) === "" ? HOME_ROUTE_ID : undefined;
}

/**
 * In-memory aggregator for page-view counters. Pure (no timers, no I/O): the
 * recorder component owns the flush schedule. Only COUNTS leave the browser,
 * keyed by IA route id and a closed nav-source set; never a URL, a param or
 * anything about the visitor.
 */
export class UiEventBatcher {
  private readonly routeViews = new Map<string, number>();
  private readonly navSources = new Map<NavSource, number>();
  private legacyRedirects = 0;
  private notFound = 0;
  private lastPathname: string | undefined;

  /**
   * A navigation landed on `pathname`. Counts a view only for a registered
   * route with a reportable id, and only when the path changed (a query-string
   * change on the same page is not a new view).
   */
  recordNavigation({
    routeId,
    pathname,
    source,
  }: {
    routeId: string | undefined;
    pathname: string;
    source: NavSource | undefined;
  }): boolean {
    if (pathname === this.lastPathname) return false;
    if (routeId === undefined || !isReportableRouteId({ routeId })) {
      // Not a counted page (an unmatched URL, a legacy URL that is about to
      // redirect). The path is not remembered, so the page it resolves to
      // is still counted once.
      return false;
    }
    this.lastPathname = pathname;
    bump({ map: this.routeViews, key: routeId });
    bump({ map: this.navSources, key: source ?? "other" });
    return true;
  }

  /** An old URL was redirected to its canonical one. */
  recordLegacyRedirect(): void {
    this.legacyRedirects += 1;
  }

  /** A "not found" page was shown. */
  recordNotFound(): void {
    this.notFound += 1;
  }

  /** Whether anything is waiting to be sent. */
  get pending(): boolean {
    return (
      this.routeViews.size > 0 ||
      this.navSources.size > 0 ||
      this.legacyRedirects > 0 ||
      this.notFound > 0
    );
  }

  /**
   * Take one batch within the contract caps. Counts above the per-entry cap
   * and entries beyond the entry cap stay buffered for the next drain.
   */
  drain(): RecordUiEventsInput | undefined {
    if (!this.pending) return undefined;
    const routeViews = takeCounts({
      map: this.routeViews,
      maxEntries: MAX_UI_ROUTE_ENTRIES,
    }).map(([routeId, count]) => ({ routeId, count }));
    const navSources = takeCounts({
      map: this.navSources,
      maxEntries: NAV_SOURCES.length,
    }).map(([source, count]) => ({ source, count }));
    const legacyRedirects = Math.min(this.legacyRedirects, MAX_UI_COUNT);
    this.legacyRedirects -= legacyRedirects;
    const notFound = Math.min(this.notFound, MAX_UI_COUNT);
    this.notFound -= notFound;
    return { routeViews, navSources, legacyRedirects, notFound };
  }
}

function bump<K>({ map, key }: { map: Map<K, number>; key: K }): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function takeCounts<K>({
  map,
  maxEntries,
}: {
  map: Map<K, number>;
  maxEntries: number;
}): [K, number][] {
  const taken: [K, number][] = [];
  for (const [key, count] of map) {
    if (taken.length >= maxEntries) break;
    const take = Math.min(count, MAX_UI_COUNT);
    taken.push([key, take]);
    if (count > take) map.set(key, count - take);
    else map.delete(key);
  }
  return taken;
}
