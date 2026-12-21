import { SETTINGS_ROOT_PATH, resolveText, type Text } from "@checkstack/common";
import type { SearchResult } from "@checkstack/command-common";

/** The route fields the page index reads (structural, for tests). */
export interface IndexableRoute {
  id: string;
  path: string;
  ia?:
    | {
        parent: string;
        label: Text;
        icon?: string;
        listed?: boolean;
        keywords?: readonly string[];
        sections?: readonly { id: string; label: Text; keywords?: readonly string[] }[];
      }
    | {
        parentRoute: string;
        label: Text;
        icon?: string;
        keywords?: readonly string[];
        sections?: readonly { id: string; label: Text; keywords?: readonly string[] }[];
      }
    | { exempt: string; reason: string };
}

/** One searchable entry: a page or one of its sections (tabs). */
export interface PageIndexEntry {
  id: string;
  title: string;
  /** Where it sits, e.g. "Settings > Organization" or "Users and access". */
  subtitle?: string;
  route: string;
  /** The page's own navigation icon, so a result looks like its sidebar entry. */
  iconName?: string;
  /** Lower-cased text the query is matched against. */
  haystack: string;
}

/**
 * The palette's page index: every page reachable without an id (listed IA
 * pages and param-less child pages such as "Manage systems"), plus one entry
 * per declared section (see `sectionRoute`). `isVisible` applies the user's access
 * (the same gate the sidebar uses); `contextOf` names where the page sits.
 * Pure.
 */
export function buildPageIndex({
  routes,
  isVisible,
  contextOf,
}: {
  routes: readonly IndexableRoute[];
  isVisible: (route: IndexableRoute) => boolean;
  contextOf: (route: IndexableRoute) => string | undefined;
}): PageIndexEntry[] {
  const entries: PageIndexEntry[] = [];
  for (const route of routes) {
    const ia = route.ia;
    if (ia === undefined || "exempt" in ia) continue;
    if ("parent" in ia && ia.listed === false) continue;
    if (route.path.includes(":")) continue;
    if (!isVisible(route)) continue;
    const pageLabel = resolveText(ia.label);
    const context = cleanContext({ context: contextOf(route), title: pageLabel });
    const iconName = "icon" in ia ? ia.icon : undefined;
    const keywords = (ia.keywords ?? []).join(" ");
    entries.push({
      id: `page:${route.id}`,
      title: pageLabel,
      subtitle: context,
      route: route.path,
      ...(iconName === undefined ? {} : { iconName }),
      haystack: `${pageLabel} ${keywords} ${context ?? ""}`.toLowerCase(),
    });
    for (const section of ia.sections ?? []) {
      const sectionLabel = resolveText(section.label);
      // A section named like its page is the page itself: one row, not two.
      if (sectionLabel.trim().toLowerCase() === pageLabel.trim().toLowerCase()) {
        continue;
      }
      entries.push({
        id: `page:${route.id}#${section.id}`,
        title: sectionLabel,
        subtitle: pageLabel,
        ...(iconName === undefined ? {} : { iconName }),
        route: sectionRoute({ path: route.path, sectionId: section.id }),
        haystack: `${sectionLabel} ${(section.keywords ?? []).join(" ")} ${pageLabel}`.toLowerCase(),
      });
    }
  }
  return entries;
}

/**
 * A page's breadcrumb context without repeats: "Systems > Systems" is
 * "Systems", and a context that only repeats the title is no context at all.
 */
export function cleanContext({
  context,
  title,
}: {
  context: string | undefined;
  title: string;
}): string | undefined {
  if (context === undefined) return undefined;
  const parts = context
    .split(" > ")
    .filter((part, index, all) => part !== all[index - 1]);
  const cleaned = parts.join(" > ");
  return cleaned.trim().toLowerCase() === title.trim().toLowerCase()
    ? undefined
    : cleaned;
}

/**
 * The URL of one declared section. A settings page's section is its own
 * path segment (`/settings/<page>/<section>`); any other page keeps the
 * `?tab=<id>` query. Pure.
 */
export function sectionRoute({
  path,
  sectionId,
}: {
  path: string;
  sectionId: string;
}): string {
  const id = encodeURIComponent(sectionId);
  return path.startsWith(`${SETTINGS_ROOT_PATH}/`)
    ? `${path}/${id}`
    : `${path}?tab=${id}`;
}

/**
 * Match the page index against a query: every word must appear; a title
 * that starts with the query ranks first, then a title containing it, then
 * keyword-only matches. An empty query matches nothing (the palette shows
 * its own empty state). Pure.
 */
export function searchPageIndex({
  entries,
  query,
  limit = 8,
}: {
  entries: readonly PageIndexEntry[];
  query: string;
  limit?: number;
}): SearchResult[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return [];
  const words = needle.split(/\s+/);
  const rank = (entry: PageIndexEntry): number => {
    const title = entry.title.toLowerCase();
    if (title.startsWith(needle)) return 0;
    if (title.includes(needle)) return 1;
    return 2;
  };
  return entries
    .filter((entry) => words.every((word) => entry.haystack.includes(word)))
    .map((entry, index) => ({ entry, index, score: rank(entry) }))
    .toSorted((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, limit)
    .map(({ entry }) => ({
      id: entry.id,
      type: "entity" as const,
      title: entry.title,
      subtitle: entry.subtitle,
      ...(entry.iconName === undefined ? {} : { iconName: entry.iconName }),
      category: "Pages",
      route: entry.route,
    }));
}
