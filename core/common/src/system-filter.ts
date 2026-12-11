import { resolveRoute, type RouteDefinition } from "./routes";

/**
 * The ONE system-filter URL contract (`?system=<id>`) shared by every index
 * page that can be narrowed to a catalog system (incidents, maintenance, SLOs,
 * automations, anomalies, health checks) and by every link INTO such a page
 * (the system hub's "All ..." links, widgets, notifications).
 *
 * Read it with {@link readSystemFilter}, build links with
 * {@link systemFilterHref} (from the route object, never a hand-built path),
 * and drop it with {@link withoutSystemFilter}. Never hand-write `?system=`:
 * `scripts/system-filter-param.test.ts` fails on it.
 */
export const SYSTEM_FILTER_PARAM = "system";

/**
 * Legacy alias of {@link SYSTEM_FILTER_PARAM}: the old management URLs and
 * the system page's "Report incident" / "Schedule maintenance" links sent
 * `?systemId=`. Still read so old bookmarks keep working.
 */
export const SYSTEM_FILTER_ALIAS_PARAM = "systemId";

/**
 * Optional display name passed along with the filter, so a page that cannot
 * read the catalog (a platform plugin) can still name the system in its chip.
 */
export const SYSTEM_FILTER_NAME_PARAM = "systemName";

const nonEmpty = (value: string | null): string | undefined =>
  value !== null && value.trim().length > 0 ? value : undefined;

/**
 * The system an index page is narrowed to: `?system=`, else the legacy
 * `?systemId=`. Blank values count as no filter.
 */
export function readSystemFilter({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): string | undefined {
  return (
    nonEmpty(searchParams.get(SYSTEM_FILTER_PARAM)) ??
    nonEmpty(searchParams.get(SYSTEM_FILTER_ALIAS_PARAM))
  );
}

/** The display name sent with the filter, falling back to the id. */
export function readSystemFilterName({
  searchParams,
  systemId,
}: {
  searchParams: URLSearchParams;
  systemId: string;
}): string {
  return nonEmpty(searchParams.get(SYSTEM_FILTER_NAME_PARAM)) ?? systemId;
}

/**
 * A copy of `searchParams` narrowed to `systemId` (or with the filter removed
 * for `undefined`). Normalizes the legacy alias onto the canonical param and
 * leaves every other param alone.
 */
export function writeSystemFilter({
  searchParams,
  systemId,
  systemName,
}: {
  searchParams: URLSearchParams;
  systemId: string | undefined;
  systemName?: string;
}): URLSearchParams {
  const next = withoutSystemFilter({ searchParams });
  if (systemId !== undefined && systemId.length > 0) {
    next.set(SYSTEM_FILTER_PARAM, systemId);
    if (systemName) next.set(SYSTEM_FILTER_NAME_PARAM, systemName);
  }
  return next;
}

/** A copy of `searchParams` without the system filter (all spellings). */
export function withoutSystemFilter({
  searchParams,
}: {
  searchParams: URLSearchParams;
}): URLSearchParams {
  const next = new URLSearchParams(searchParams);
  next.delete(SYSTEM_FILTER_PARAM);
  next.delete(SYSTEM_FILTER_ALIAS_PARAM);
  next.delete(SYSTEM_FILTER_NAME_PARAM);
  return next;
}

/**
 * The resolved path of an index route narrowed to one system, e.g.
 * `systemFilterHref({ route: incidentRoutes.routes.overview, systemId })` ->
 * `/incidents?system=<id>`. The path comes from the route object, so a moved
 * route can never leave a stale link behind.
 */
export function systemFilterHref({
  route,
  systemId,
  systemName,
  query,
}: {
  route: RouteDefinition<never>;
  systemId: string;
  systemName?: string;
  /** Other params of the target page, e.g. `{ action: "create" }`. */
  query?: Readonly<Record<string, string>>;
}): string {
  const params = writeSystemFilter({
    searchParams: new URLSearchParams(query),
    systemId,
    systemName,
  });
  const search = params.toString();
  const path = resolveRoute(route);
  return search.length > 0 ? `${path}?${search}` : path;
}
