import { createRoutes, IaNodes, resolveRoute } from "@checkstack/common";

/**
 * Settings > Platform > Queue and cache. The queue plugin owns the page; the
 * cache plugin contributes its section by page id. Sections are
 * `/settings/queue-and-cache/<section>`.
 */
export const queueRoutes = createRoutes(
  "queue",
  {
    settings: {
      path: "/queue-and-cache",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Queue and cache",
        order: 0,
        keywords: ["infrastructure", "jobs", "workers", "redis", "bullmq"],
        sections: [
          { id: "queue", label: "Queue" },
          { id: "cache", label: "Cache" },
        ],
      },
    },
    settingsSection: {
      path: "/queue-and-cache/:section",
      ia: {
        parent: IaNodes.settingsPlatform,
        label: "Queue and cache",
        listed: false,
      },
    },
  },
  { mount: "/settings" },
);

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
