/**
 * Pure route matching (no React, no react-router): which registered route a
 * pathname belongs to. Mirrors react-router's ranking for the patterns plugins
 * use (static segments and `:params`, no splats): a pattern matches only a
 * pathname with the same number of segments, and at the first differing
 * segment a static segment beats a param (`/systems/map` beats
 * `/systems/:systemId`).
 */

/** A route the matcher can consider. */
export interface MatchableRoute {
  id: string;
  /** Absolute path pattern, e.g. `/systems/:systemId`. */
  path: string;
}

function segmentsOf(path: string): string[] {
  return path.split("/").filter((segment) => segment !== "");
}

/**
 * Normalise a pattern for identity comparison: params lose their names and a
 * trailing slash is dropped, so `/a/:x/` and `/a/:y` compare equal.
 */
export function normalizePattern(path: string): string {
  const segments = segmentsOf(path).map((segment) =>
    segment.startsWith(":") ? ":" : segment,
  );
  return `/${segments.join("/")}`;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Match `pathname` against one pattern. Returns the decoded params on a match,
 * undefined otherwise. Static segments compare case-sensitively; a trailing
 * slash on either side is ignored.
 */
export function matchPattern({
  pattern,
  pathname,
}: {
  pattern: string;
  pathname: string;
}): Record<string, string> | undefined {
  const patternSegments = segmentsOf(pattern);
  const pathSegments = segmentsOf(pathname);
  if (patternSegments.length !== pathSegments.length) return undefined;
  const params: Record<string, string> = {};
  for (const [index, segment] of patternSegments.entries()) {
    const actual = pathSegments[index];
    if (segment.startsWith(":")) {
      params[segment.slice(1)] = safeDecode(actual);
    } else if (segment !== actual) {
      return undefined;
    }
  }
  return params;
}

/**
 * Compare two patterns of the same length by specificity: negative when `a`
 * ranks higher. At the first segment where one is static and the other a
 * param, the static one wins.
 */
export function comparePatternRank(a: string, b: string): number {
  const sa = segmentsOf(a);
  const sb = segmentsOf(b);
  const length = Math.min(sa.length, sb.length);
  for (let index = 0; index < length; index++) {
    const aParam = sa[index].startsWith(":");
    const bParam = sb[index].startsWith(":");
    if (aParam !== bParam) return aParam ? 1 : -1;
  }
  return 0;
}

/** The best-ranked match among several candidates, with its params. */
export function bestMatch<T extends { path: string }>({
  pathname,
  candidates,
}: {
  pathname: string;
  candidates: readonly T[];
}): { candidate: T; params: Record<string, string> } | undefined {
  let best: { candidate: T; params: Record<string, string> } | undefined;
  for (const candidate of candidates) {
    const params = matchPattern({ pattern: candidate.path, pathname });
    if (params === undefined) continue;
    if (
      best === undefined ||
      comparePatternRank(candidate.path, best.candidate.path) < 0
    ) {
      best = { candidate, params };
    }
  }
  return best;
}

/**
 * The id of the registered route `pathname` renders, plus its params, or
 * undefined when no route matches (e.g. a legacy URL about to redirect).
 */
export function matchRouteId({
  pathname,
  routes,
}: {
  pathname: string;
  routes: readonly MatchableRoute[];
}): { routeId: string; params: Record<string, string> } | undefined {
  const match = bestMatch({ pathname, candidates: routes });
  return match
    ? { routeId: match.candidate.id, params: match.params }
    : undefined;
}
