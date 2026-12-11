import {
  buildSettingsRegistry,
  describeWhoCanChange,
  evaluateGate,
  resolveOptionalText,
  resolveSettingsPath,
  resolveText,
  SETTINGS_GROUP_META,
  SETTINGS_ROOT_PATH,
  type GatePrincipal,
  type ResolvedSettingsPage,
  type SettingsGroup,
  type SettingsGroupMeta,
  type SettingsSearchEntry,
  type SettingsSearchHit,
} from "@checkstack/common";
import type {
  AppRoute,
  RegisteredSettings,
  SettingsPageView,
  SettingsSectionLayout,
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

/** What the shell renders for the current URL. */
export type SettingsLocation =
  /** `/settings` itself. */
  | { kind: "index" }
  /** A path under `/settings` that is not a registered settings page (e.g. About). */
  | { kind: "unregistered" }
  /** A registered page (or section) the caller may not see. */
  | { kind: "denied"; page: ResolvedSettingsPage }
  | { kind: "page"; view: SettingsPageView };

/**
 * PURE: resolve the current URL against every registered page and the pages
 * the caller may see. A segment that names a section selects it; any other
 * segment (a sub-route such as `/plugins/install`) leaves the page's default.
 */
export function resolveSettingsLocation({
  pathname,
  allPages,
  visiblePages,
  layouts,
}: {
  pathname: string;
  allPages: readonly ResolvedSettingsPage[];
  visiblePages: readonly ResolvedSettingsPage[];
  layouts: ReadonlyMap<string, SettingsSectionLayout>;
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
type ResolvedNav = NonNullable<AppRoute["nav"]>;

/**
 * A plugin page placed under a settings section by its route's `ia.parent`
 * (`IaNodes.settingsPlatform`, ...) instead of a settings page descriptor.
 * Third-party plugins place their pages this way. The page lives at its own
 * path (e.g. `/widget`), so the settings nav links to that path.
 */
export interface SettingsRouteLink {
  id: string;
  group: SettingsGroup;
  label: ResolvedNav["label"];
  icon: ResolvedNav["icon"];
  order: number;
  path: string;
}

/** The settings group whose IA node is `node`, if any. */
function settingsGroupOfNode({ node }: { node: string }): SettingsGroup | undefined {
  return (Object.keys(SETTINGS_GROUP_META) as SettingsGroup[]).find(
    (group) => SETTINGS_GROUP_META[group].iaNode === node,
  );
}

/**
 * PURE: the listed routes the caller may open that sit under a settings
 * section. Routes synthesized from settings page descriptors (under
 * `SETTINGS_ROOT_PATH`) are already pages, so they are skipped.
 */
export function settingsRouteLinks({
  routes,
  principal,
}: {
  routes: readonly Pick<AppRoute, "id" | "path" | "nav">[];
  principal: GatePrincipal;
}): SettingsRouteLink[] {
  const links: SettingsRouteLink[] = [];
  for (const route of routes) {
    if (!route.nav) continue;
    if (
      route.path === SETTINGS_ROOT_PATH ||
      route.path.startsWith(`${SETTINGS_ROOT_PATH}/`)
    ) {
      continue;
    }
    const group = settingsGroupOfNode({ node: route.nav.group });
    if (!group) continue;
    if (!evaluateGate({ gate: route.nav.gate, principal })) continue;
    links.push({
      id: route.id,
      group,
      label: route.nav.label,
      icon: route.nav.icon,
      order: route.nav.order,
      path: route.path,
    });
  }
  return links;
}

export interface SettingsNavGroup {
  group: SettingsGroup;
  meta: SettingsGroupMeta;
  pages: ResolvedSettingsPage[];
  /** Plugin pages placed under this section by route ({@link SettingsRouteLink}). */
  links: SettingsRouteLink[];
}

/** PURE: visible pages and route links grouped Personal / Organization / Platform; empty groups dropped. */
export function groupSettingsPages({
  pages,
  links = [],
}: {
  pages: readonly ResolvedSettingsPage[];
  links?: readonly SettingsRouteLink[];
}): SettingsNavGroup[] {
  const groups = (Object.keys(SETTINGS_GROUP_META) as SettingsGroup[]).toSorted(
    (a, b) => SETTINGS_GROUP_META[a].order - SETTINGS_GROUP_META[b].order,
  );
  return groups
    .map((group) => ({
      group,
      meta: SETTINGS_GROUP_META[group],
      pages: pages.filter((page) => page.group === group),
      links: links
        .filter((link) => link.group === group)
        .toSorted(
          (a, b) =>
            a.order - b.order ||
            resolveText(a.label).localeCompare(resolveText(b.label)),
        ),
    }))
    .filter((entry) => entry.pages.length > 0 || entry.links.length > 0);
}

/** PURE: where `/settings` lands - the first visible page (Personal > Profile for signed-in users). */
export function firstSettingsPath({
  pages,
}: {
  pages: readonly ResolvedSettingsPage[];
}): string | undefined {
  const [first] = groupSettingsPages({ pages }).flatMap((group) => group.pages);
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

/** PURE: the field anchor id named by a `#field-<id>` hash, if any. */
export function fieldAnchorFromHash(hash: string): string | undefined {
  const match = /^#field-(.+)$/.exec(hash);
  return match ? `field-${decodeURIComponent(match[1])}` : undefined;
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
 * PURE: the "who can change this" line for a denied page or section, derived
 * from the gates of the denied sections (a denied section URL names just that
 * section; a denied page considers all its sections).
 */
export function deniedHint({
  page,
  segment,
}: {
  page: ResolvedSettingsPage;
  segment?: string;
}): string {
  const named = segment
    ? page.sections.filter((section) => section.id === segment)
    : [];
  const sections = named.length > 0 ? named : page.sections;
  return describeWhoCanChange({ gate: { any: sections.map((s) => s.gate) } });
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
