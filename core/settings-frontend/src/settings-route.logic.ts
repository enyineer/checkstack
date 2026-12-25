import {
  buildSettingsRegistry,
  describeWhoCanOpen,
  resolveOptionalText,
  resolveSettingsPath,
  resolveText,
  SETTINGS_GROUP_META,
  SettingsGroups,
  SETTINGS_ROOT_PATH,
  settingsRoutes,
  type ClosedPageText,
  type ResolvedSettingsPage,
  type SettingsGroup,
  type SettingsGroupMeta,
  type SettingsSearchEntry,
  type SettingsSearchHit,
} from "@checkstack/common";
import {
  matchRouteId,
  type AppRoute,
  type RegisteredSettings,
  type SettingsPageView,
  type SettingsSectionLayout,
} from "@checkstack/frontend-api";

/**
 * Pure routing model of the settings shell: which page and section a URL
 * selects, and what the caller may see. No React, unit-tested.
 */

/** The settings pages as registered (all of them, before access filtering). */
export function resolveRegisteredPages({
  settings,
}: {
  settings: RegisteredSettings;
}): { pages: ResolvedSettingsPage[]; layouts: Map<string, SettingsSectionLayout> } {
  const { pages } = buildSettingsRegistry({
    pages: settings.pages.map((registration) => registration.descriptor),
    sections: settings.sections.map((registration) => registration.contribution),
  });
  const layouts = new Map<string, SettingsSectionLayout>(
    settings.pages.map((registration) => [
      registration.descriptor.id,
      registration.sectionLayout ?? "stack",
    ]),
  );
  return { pages, layouts };
}

/** `/settings/<page>/<segment>/...` split into its parts. */
export function parseSettingsPath(pathname: string): {
  pageId?: string;
  segment?: string;
} {
  const root = `${SETTINGS_ROOT_PATH}/`;
  if (!pathname.startsWith(root)) return {};
  const [pageId, segment] = pathname
    .slice(root.length)
    .split("/")
    .filter((part) => part !== "")
    .map((part) => decodeURIComponent(part));
  return { pageId, segment };
}

/**
 * PURE: the settings page the sidebar marks as open. That is the page in the
 * address. A page of another plugin below it (a team's channel at
 * `/settings/team-channels/...`) is no settings page itself, so its nearest
 * ancestor in the breadcrumb that is one counts.
 */
export function activeSettingsPageId({
  pathname,
  pageIds,
  routes,
}: {
  pathname: string;
  pageIds: ReadonlySet<string>;
  routes: readonly AppRoute[];
}): string | undefined {
  const { pageId } = parseSettingsPath(pathname);
  if (pageId === undefined || pageIds.has(pageId)) return pageId;
  const byId = new Map(routes.map((route) => [route.id, route]));
  const seen = new Set<string>();
  let current = byId.get(matchRouteId({ pathname, routes })?.routeId ?? "");
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id);
    const id = parseSettingsPath(current.fullPath).pageId;
    if (id !== undefined && pageIds.has(id)) return id;
    current =
      current.ia !== undefined && "parentRoute" in current.ia
        ? byId.get(current.ia.parentRoute)
        : undefined;
  }
  return pageId;
}

/** What the shell renders for the current URL. */
export type SettingsLocation =
  /** `/settings` itself. */
  | { kind: "index" }
  /** A path under `/settings` that is not a registered settings page. */
  | { kind: "unregistered" }
  /** A registered page (or section) the caller may not see. */
  | { kind: "denied"; page: ResolvedSettingsPage }
  /**
   * The page exists and the caller may see it, but it has no section with the
   * name in the address: an old address to redirect, or a page that is gone.
   */
  | { kind: "unknownSection" }
  | { kind: "page"; view: SettingsPageView };

/**
 * PURE: resolve the current URL against every registered page and the pages
 * the caller may see. A segment that names a section selects it; a sub-route
 * (such as `/plugins/install`) leaves the page's default. A segment that is
 * neither is `unknownSection`, never silently the page's first section.
 */
export function resolveSettingsLocation({
  pathname,
  allPages,
  visiblePages,
  layouts,
  matchedRouteId,
}: {
  pathname: string;
  allPages: readonly ResolvedSettingsPage[];
  visiblePages: readonly ResolvedSettingsPage[];
  layouts: ReadonlyMap<string, SettingsSectionLayout>;
  /**
   * The route the app matched for `pathname`. The page's own `:section` route
   * catches every single segment, so it tells a sub-route from a wrong name.
   */
  matchedRouteId: string | undefined;
}): SettingsLocation {
  let end = pathname.length;
  while (end > 0 && pathname[end - 1] === "/") end--;
  const trimmed = pathname.slice(0, end);
  if (trimmed === SETTINGS_ROOT_PATH) return { kind: "index" };
  const { pageId, segment } = parseSettingsPath(trimmed);
  const page = allPages.find((candidate) => candidate.id === pageId);
  if (!page) return { kind: "unregistered" };
  const visible = visiblePages.find((candidate) => candidate.id === page.id);
  if (!visible) return { kind: "denied", page };
  const declaresSegment =
    segment !== undefined && page.sections.some((s) => s.id === segment);
  const segmentVisible =
    segment !== undefined && visible.sections.some((s) => s.id === segment);
  if (declaresSegment && !segmentVisible) return { kind: "denied", page };
  if (
    segment !== undefined &&
    !declaresSegment &&
    matchedRouteId === settingsRoutes(page).section.id
  ) {
    return { kind: "unknownSection" };
  }
  const layout = layouts.get(page.id) ?? "stack";
  const sections = visible.sections.map((section) => ({
    id: section.id,
    label: resolveText(section.label),
    description: resolveOptionalText(section.description),
    href: resolveSettingsPath({ page, section: section.id }),
  }));
  let activeSectionId: string | undefined;
  if (segmentVisible) activeSectionId = segment;
  else if (layout === "tabs" && segment === undefined) {
    activeSectionId = sections[0]?.id;
  }
  return {
    kind: "page",
    view: {
      pageId: page.id,
      title: resolveText(page.label),
      description: resolveText(page.description),
      layout,
      sections,
      activeSectionId,
      subRoute: segment !== undefined && !declaresSegment,
    },
  };
}

/** A group of the section nav with its visible pages. */
export interface SettingsNavGroup {
  group: SettingsGroup;
  meta: SettingsGroupMeta;
  pages: ResolvedSettingsPage[];
}

/** PURE: visible pages by group (Personal first, Installation last); empty groups dropped. */
export function groupSettingsPages({
  pages,
}: {
  pages: readonly ResolvedSettingsPage[];
}): SettingsNavGroup[] {
  const groups = (Object.keys(SETTINGS_GROUP_META) as SettingsGroup[]).toSorted(
    (a, b) => SETTINGS_GROUP_META[a].order - SETTINGS_GROUP_META[b].order,
  );
  return groups
    .map((group) => ({
      group,
      meta: SETTINGS_GROUP_META[group],
      pages: pages.filter((page) => page.group === group),
    }))
    .filter((entry) => entry.pages.length > 0);
}

/** PURE: where `/settings` lands - the first visible page (Personal > Profile for signed-in users). */
export function firstSettingsPath({
  pages,
}: {
  pages: readonly ResolvedSettingsPage[];
}): string | undefined {
  // The Installation group is there for everyone, so it says nothing about
  // whether the caller has settings; it is never what "Settings" opens.
  const [first] = groupSettingsPages({
    pages: pages.filter((page) => page.group !== SettingsGroups.installation),
  }).flatMap((group) => group.pages);
  return first ? resolveSettingsPath({ page: first }) : undefined;
}

/** PURE: move a keyboard selection through `count` results, wrapping around. */
export function moveSelection({
  current,
  count,
  delta,
}: {
  current: number;
  count: number;
  delta: 1 | -1;
}): number {
  if (count === 0) return -1;
  if (current < 0) return delta === 1 ? 0 : count - 1;
  return (current + delta + count) % count;
}

/**
 * PURE: the element a hash points at: a field (`#field-<id>`) or a card
 * (`#section-<id>`). Any other hash is not ours to scroll to.
 */
export function anchorFromHash(hash: string): string | undefined {
  const match = /^#((?:field|section)-.+)$/.exec(hash);
  return match ? decodeURIComponent(match[1]) : undefined;
}

/**
 * PURE: what a page the caller may not see renders. Wait while access facts
 * load; send a signed-out visitor to sign in (every settings page is for a
 * signed-in user); otherwise the standard access-denied state.
 */
export function deniedOutcome({
  loading,
  isAuthenticated,
}: {
  loading: boolean;
  isAuthenticated: boolean;
}): "loading" | "sign-in" | "denied" {
  if (loading) return "loading";
  return isAuthenticated ? "denied" : "sign-in";
}

/**
 * PURE: why a page or section is closed and who can open it, derived from the
 * gates of the denied sections (a denied section URL names just that section;
 * a denied page considers all its sections).
 */
export function deniedText({
  page,
  segment,
}: {
  page: ResolvedSettingsPage;
  segment?: string;
}): ClosedPageText {
  const named = segment
    ? page.sections.filter((section) => section.id === segment)
    : [];
  const sections = named.length > 0 ? named : page.sections;
  return describeWhoCanOpen({ gate: { any: sections.map((s) => s.gate) } });
}

/**
 * PURE: the page-level entries of a settings search index, as hits in index
 * order (group order, then page order). Shown when the search box is focused
 * but empty, so the one box is also the page picker on a narrow screen (UX
 * critic M14: search, a page dropdown and tabs stacked three controls deep).
 */
export function pageHits({
  index,
}: {
  index: readonly SettingsSearchEntry[];
}): SettingsSearchHit[] {
  return index
    .filter((entry) => entry.sectionId === undefined && entry.fieldId === undefined)
    .map((entry) => ({ entry, score: 0, match: "label" as const }));
}
