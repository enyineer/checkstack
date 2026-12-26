/**
 * Permanent redirects from old URLs (pure, no React). Two sources:
 *  - `RouteSpec.legacy` on a route: a plain rename. The old path's params fill
 *    the canonical path and the query string and hash are preserved.
 *  - `FrontendPlugin.redirects`: a function, for targets that depend on the
 *    query string.
 * The shell renders every rule as a `<Navigate replace>` route; this module
 * owns the target computation so it can be unit-tested for the whole table.
 */
import { fillRoutePath } from "@checkstack/common";
import type { LegacyRedirect } from "./plugin";
import { bestMatch, comparePatternRank } from "./route-match";

/** One redirect the shell registers. */
export interface RedirectRule {
  /** Absolute old path pattern. */
  path: string;
  /** Build the new URL (path + query) from the match. */
  to: (context: {
    params: Record<string, string>;
    search: URLSearchParams;
  }) => string;
  /** `legacy` (plain rename of `routeId`) or `plugin` (function redirect). */
  source: "legacy" | "plugin";
  /** The canonical route a legacy rule redirects to. */
  routeId?: string;
  /** The plugin that declared the rule. */
  pluginId: string;
}

/** Route fields needed to derive legacy rules. */
export interface LegacyRouteInfo {
  id: string;
  pluginId: string;
  /** Absolute canonical path pattern. */
  path: string;
  legacy?: readonly string[];
}

/**
 * A redirect target with the old URL's hash. A target may carry its own hash
 * (an old page that is now a card of another page); a hash in the old URL is
 * more precise and wins, so the result never has two.
 */
export function withRedirectHash({
  target,
  hash,
}: {
  target: string;
  /** The old URL's hash with its `#`, or an empty string. */
  hash: string;
}): string {
  if (hash === "" || hash === "#") return target;
  const at = target.indexOf("#");
  return `${at === -1 ? target : target.slice(0, at)}${hash}`;
}

/** Params come out of the matcher decoded; a path needs them encoded again. */
function encodeParams(params: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(params).map(([key, value]) => [key, encodeURIComponent(value)]),
  );
}

function withQuery({
  path,
  search,
}: {
  path: string;
  search: URLSearchParams;
}): string {
  const query = search.toString();
  return query === "" ? path : `${path}?${query}`;
}

/** Rules for every `legacy` path of every route, plus the plugin redirects. */
export function buildRedirectRules({
  routes,
  pluginRedirects = [],
}: {
  routes: readonly LegacyRouteInfo[];
  pluginRedirects?: readonly { pluginId: string; redirect: LegacyRedirect }[];
}): RedirectRule[] {
  const rules: RedirectRule[] = [];
  // Function redirects first: when both declare the same old path, the
  // query-aware one wins.
  for (const { pluginId, redirect } of pluginRedirects) {
    rules.push({
      path: redirect.from,
      to: redirect.to,
      source: "plugin",
      pluginId,
    });
  }
  for (const route of routes) {
    for (const legacyPath of route.legacy ?? []) {
      rules.push({
        path: legacyPath,
        to: ({ params, search }) =>
          withQuery({
            path: fillRoutePath({ path: route.path, params: encodeParams(params) }),
            search,
          }),
        source: "legacy",
        routeId: route.id,
        pluginId: route.pluginId,
      });
    }
  }
  return rules;
}

/**
 * The URL an old location redirects to, or undefined when no rule applies or
 * a canonical route outranks the best rule (canonical pages always win over
 * redirects, e.g. the public `/statuspage/view/:slug` over the legacy
 * `/statuspage/:id`). `search` may include the leading `?`; `hash` is carried
 * over unchanged.
 */
export function resolveRedirect({
  pathname,
  search = "",
  hash = "",
  rules,
  canonicalPaths = [],
}: {
  pathname: string;
  search?: string;
  hash?: string;
  rules: readonly RedirectRule[];
  canonicalPaths?: readonly string[];
}): string | undefined {
  const match = bestMatch({ pathname, candidates: rules });
  if (match === undefined) return undefined;
  const canonical = bestMatch({
    pathname,
    candidates: canonicalPaths.map((path) => ({ path })),
  });
  if (
    canonical !== undefined &&
    comparePatternRank(canonical.candidate.path, match.candidate.path) <= 0
  ) {
    return undefined;
  }
  const target = match.candidate.to({
    params: match.params,
    search: new URLSearchParams(search),
  });
  return withRedirectHash({ target, hash });
}
