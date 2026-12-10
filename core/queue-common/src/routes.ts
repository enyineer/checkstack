import { resolveRoute, settingsRouteMap } from "@checkstack/common";
import { queueAndCacheSettingsPage } from "./settings";

/**
 * Settings > Platform > Queue and cache, derived from the settings page
 * descriptor. The queue plugin owns the page; the cache plugin contributes its
 * section by page id. Sections are `/settings/queue-and-cache/<section>`.
 */
export const queueRoutes = settingsRouteMap(queueAndCacheSettingsPage);

/** Old `?tab=` values of the removed infrastructure page, by section. */
const LEGACY_TABS: Record<string, string> = {
  queue: "queue",
  "queue.infrastructure.tab": "queue",
  cache: "cache",
  "cache.infrastructure.tab": "cache",
};

/**
 * Where an old `/infrastructure/config?tab=<tab>` URL lands. Other query
 * params are kept.
 */
export function infrastructureConfigRedirect({
  search,
}: {
  search: URLSearchParams;
}): string {
  const section = LEGACY_TABS[search.get("tab") ?? ""];
  const rest = new URLSearchParams(search);
  rest.delete("tab");
  const query = rest.toString();
  const path = section
    ? resolveRoute(queueRoutes.routes.settingsSection, { section })
    : resolveRoute(queueRoutes.routes.settings);
  return query === "" ? path : `${path}?${query}`;
}

/** Query-aware redirects the queue frontend registers. */
export const queueLegacyRedirects: ReadonlyArray<{
  from: string;
  to: (context: { search: URLSearchParams }) => string;
}> = [
  {
    from: "/infrastructure/config",
    to: ({ search }) => infrastructureConfigRedirect({ search }),
  },
];
