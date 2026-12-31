import {
  IA_SETTINGS,
  IaNodes,
  buildSettingsRegistry,
  filterVisibleSettings,
  evaluateGate,
  resolveText,
  type ContributedSettingsSection,
  type Gate,
  type GatePrincipal,
  type IaNodeId,
  type SettingsPageDescriptor,
  type Text,
  trimTrailingSlashes,
} from "@checkstack/common";
import { IA_LEVEL1, IA_SETTINGS_SECTIONS } from "@checkstack/common/host";
import { matchRouteId, type IaTree } from "@checkstack/frontend-api";
import { iaRootOf, listedAncestorOf, revealTarget } from "@checkstack/frontend-api/host";

/**
 * Sidebar section order, derived from the IA: the level-1 nodes (Home has no
 * listed children; it is the shell's own top entry), then the settings
 * sections, then Settings itself (unlisted children of the root).
 */
export const IA_GROUP_ORDER: readonly string[] = [
  ...IA_LEVEL1.map((node) => node.id),
  ...IA_SETTINGS_SECTIONS.map((section) => section.id),
  IA_SETTINGS.id,
];

/**
 * The nav-entry fields the sidebar filtering/grouping reads. Kept structural so
 * this logic is pure and unit-testable without the registry or React.
 */
export interface NavLike {
  /** The IA node the entry sits under (`ia.parent`). */
  group: string;
  /** Plain string or message ref; resolve with `useText()` to render. */
  label: Text;
  order: number;
  /** The route's gate: the same value the route guard evaluates. */
  gate: Gate;
}

/** One rendered sidebar section: a group label and its visible entries. */
export interface NavGroupOf<R> {
  group: string;
  items: R[];
  /**
   * True when the group has exactly one visible entry. The sidebar renders
   * these as flat top-level items (no group header) to cut visual chrome for
   * single-item sections (e.g. Automation).
   */
  flat: boolean;
}

/**
 * Filter routes to the ones the current user may see, group them by section, and
 * order both groups and items. A route is visible when it is listed (`nav`) AND
 * its gate passes for the caller: the one evaluator (`evaluateGate`) the route
 * guard, the settings landing and the palette also use, so an entry shows
 * exactly when its page opens.
 *
 * Crucially, groups are built ONLY from visible routes, so a section whose every
 * entry is filtered out is not returned at all - e.g. the Infrastructure entry
 * disappears for a user who can read none of its tabs. Pure: no registry, no
 * hooks, no DOM.
 */
export function selectNavGroups<R extends { nav?: NavLike }>({
  routes,
  principal,
  groupOrder,
}: {
  routes: R[];
  principal: GatePrincipal;
  groupOrder: readonly string[];
}): Array<NavGroupOf<R & { nav: NavLike }>> {
  const visible = routes.filter(
    (route): route is R & { nav: NavLike } =>
      route.nav !== undefined &&
      evaluateGate({ gate: route.nav.gate, principal }),
  );

  const byGroup = new Map<string, Array<R & { nav: NavLike }>>();
  for (const route of visible) {
    const list = byGroup.get(route.nav.group);
    if (list) list.push(route);
    else byGroup.set(route.nav.group, [route]);
  }

  const orderOf = (group: string): number => {
    const index = groupOrder.indexOf(group);
    return index === -1 ? groupOrder.length : index;
  };

  return [...byGroup.entries()]
    .toSorted(([a], [b]) => orderOf(a) - orderOf(b) || a.localeCompare(b))
    .map(([group, items]) => {
      const sorted = items.toSorted(
        (a, b) =>
          a.nav.order - b.nav.order ||
          resolveText(a.nav.label).localeCompare(resolveText(b.nav.label)),
      );
      return { group, items: sorted, flat: sorted.length === 1 };
    });
}

/**
 * The ONE sidebar entry to highlight for `pathname`, by IA rather than by URL
 * prefix: match the route the URL renders, then walk its IA ancestors
 * (`parentRoute` chain) to the nearest LISTED route the user can see. So a
 * system's health check page highlights Systems, `/health-checks/runs`
 * highlights Health checks, and a page whose URL shares no prefix with its
 * entry still highlights it. Returns undefined when the URL matches no route
 * (e.g. Home, or a legacy URL about to redirect) or no visible ancestor is
 * listed. Pure.
 */
export function selectActiveNavRouteId({
  pathname,
  routes,
  tree,
  visibleNavIds,
}: {
  pathname: string;
  /** Every registered route (id + absolute path). */
  routes: readonly { id: string; path: string }[];
  tree: IaTree;
  /** Ids of the entries currently rendered in the sidebar. */
  visibleNavIds: ReadonlySet<string>;
}): string | undefined {
  const match = matchRouteId({ pathname, routes });
  if (match === undefined) return undefined;
  return listedAncestorOf({
    tree,
    routeId: match.routeId,
    visible: visibleNavIds,
  });
}

/**
 * Persisted per-group collapse choices: `true` = the user collapsed it,
 * `false` = the user expanded it. Groups absent from the map follow their
 * default (see `isGroupCollapsed`).
 */
export type GroupCollapseOverrides = Record<string, boolean>;

/** Parse persisted overrides defensively (bad JSON / wrong shape -> empty). */
export function parseGroupCollapseOverrides(
  raw: string | null | undefined,
): GroupCollapseOverrides {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const result: GroupCollapseOverrides = {};
    for (const [group, value] of Object.entries(parsed)) {
      if (typeof value === "boolean") result[group] = value;
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Whether a headed group renders collapsed. An explicit user choice always
 * wins. Without one, the group containing the active page is expanded (so the
 * highlighted entry is visible), and otherwise the group follows its default
 * (admin sections start collapsed).
 */
export function isGroupCollapsed({
  group,
  overrides,
  collapsedByDefault,
  activeGroup,
}: {
  group: string;
  overrides: GroupCollapseOverrides;
  collapsedByDefault: ReadonlySet<string>;
  activeGroup: string | undefined;
}): boolean {
  const explicit = overrides[group];
  if (explicit !== undefined) return explicit;
  if (group === activeGroup) return false;
  return collapsedByDefault.has(group);
}

/** One level-1 entry of the sidebar with its visible children. */
export interface SidebarRoot<R> {
  id: IaNodeId;
  label: string;
  /** Path of the node's landing page. */
  landing: string;
  /** Visible listed children, minus the entry whose path IS the landing. */
  children: R[];
}

function trimTrailingSlash(path: string): string {
  return path.length > 1 ? trimTrailingSlashes(path) : path;
}

function samePath(a: string, b: string): boolean {
  return trimTrailingSlash(a) === trimTrailingSlash(b);
}

/**
 * The six level-1 entries (from `IA_LEVEL1`) with the children the user can
 * see. Home is always shown. Any other node is shown when at least one of its
 * listed routes is visible (its landing page is one of them, or the shell
 * renders a landing listing them). Pure.
 */
export function selectSidebarRoots<R extends { path: string; nav: NavLike }>({
  visibleRoutes,
}: {
  /** Listed routes the user may see (already access-filtered). */
  visibleRoutes: readonly R[];
}): SidebarRoot<R>[] {
  const roots: SidebarRoot<R>[] = [];
  for (const node of IA_LEVEL1) {
    const all = visibleRoutes
      .filter((route) => route.nav.group === node.id)
      .toSorted(
        (a, b) =>
          a.nav.order - b.nav.order ||
          resolveText(a.nav.label).localeCompare(resolveText(b.nav.label)),
      );
    if (node.id !== IaNodes.home && all.length === 0) continue;
    roots.push({
      id: node.id,
      label: resolveText(node.label),
      landing: node.landing,
      children: all.filter((route) => !samePath(route.path, node.landing)),
    });
  }
  return roots;
}

/**
 * The IA root (a level-1 node or Settings) the current URL belongs to, by IA
 * rather than by URL prefix: the matched route's root, else (shell pages such
 * as Home and the landings) the node whose landing the path equals or sits
 * under. Settings sections collapse to Settings. Pure.
 */
export function selectActiveRoot({
  pathname,
  routes,
  tree,
}: {
  pathname: string;
  routes: readonly { id: string; path: string }[];
  tree: IaTree;
}): IaNodeId | undefined {
  const match = matchRouteId({ pathname, routes });
  if (match !== undefined) {
    const root = iaRootOf({ tree, routeId: match.routeId });
    if (root !== undefined) return root;
  }
  if (samePath(pathname, "/")) return IaNodes.home;
  for (const node of [...IA_LEVEL1, IA_SETTINGS]) {
    if (node.landing === "/") continue;
    if (samePath(pathname, node.landing) || pathname.startsWith(`${node.landing}/`)) {
      return node.id;
    }
  }
  return undefined;
}

/** Sidebar presentation: full rows, or the 88px labeled rail. */
export type SidebarMode = "docked" | "rail";

/** Parse the persisted mode; unknown values fall back to `fallback`. */
export function parseSidebarMode({
  raw,
  fallback,
}: {
  raw: string | null | undefined;
  fallback: SidebarMode;
}): SidebarMode {
  return raw === "docked" || raw === "rail" ? raw : fallback;
}

/** Default mode for a viewport: the rail below 1280px, docked above. */
export function defaultSidebarMode({
  viewportWidth,
}: {
  viewportWidth: number | undefined;
}): SidebarMode {
  return viewportWidth !== undefined && viewportWidth < 1280 ? "rail" : "docked";
}

/**
 * Whether the Settings entry belongs in the sidebar: the caller can open at
 * least one settings page (same registry and gates as the settings area).
 * While access is still loading it stays, so signed-in users see no flicker.
 * A guest typically has none (every personal page needs an account), so the
 * entry would only lead to "no settings for you here". Pure.
 */
export function showSettingsEntry({
  pages,
  sections,
  principal,
  loading,
}: {
  pages: readonly SettingsPageDescriptor[];
  sections: readonly ContributedSettingsSection[];
  principal: GatePrincipal;
  loading: boolean;
}): boolean {
  if (loading) return true;
  const { pages: resolved } = buildSettingsRegistry({ pages, sections });
  return filterVisibleSettings({ pages: resolved, principal }).length > 0;
}

/** Whether `pathname` is `prefix` itself or sits under it (segment-aware). */
export function isUnderPathPrefix({
  pathname,
  prefix,
}: {
  pathname: string;
  prefix: string;
}): boolean {
  const base = trimTrailingSlash(prefix);
  const path = trimTrailingSlash(pathname);
  return path === base || path.startsWith(`${base}/`);
}

/**
 * The sidebar mode (a `SidebarModeSlot` registration) that owns `pathname`,
 * or undefined for the normal app sidebar. The longest matching prefix wins,
 * so a nested mode would beat its parent. Pure.
 */
export function resolveSidebarMode<M extends { pathPrefix: string }>({
  pathname,
  modes,
}: {
  pathname: string;
  modes: readonly M[];
}): M | undefined {
  let best: M | undefined;
  for (const mode of modes) {
    if (!isUnderPathPrefix({ pathname, prefix: mode.pathPrefix })) continue;
    if (
      best === undefined ||
      trimTrailingSlash(mode.pathPrefix).length >
        trimTrailingSlash(best.pathPrefix).length
    ) {
      best = mode;
    }
  }
  return best;
}

/**
 * The effective desktop presentation: a sidebar mode always renders docked
 * (its list needs labels and has no flyout children), whatever the persisted
 * docked / rail preference is. The preference itself is untouched, so the
 * app sidebar comes back as the user left it. Pure.
 */
export function effectiveSidebarMode({
  preference,
  modeActive,
}: {
  preference: SidebarMode;
  modeActive: boolean;
}): SidebarMode {
  return modeActive ? "docked" : preference;
}

/** Where "Back to app" goes when no earlier app location is known. */
export const BACK_TO_APP_FALLBACK = "/";

/**
 * The location to remember for "Back to app": the current one while it is
 * outside every sidebar mode, else the previously remembered one (else Home).
 * `current` includes the search and hash so a filtered list is restored. Pure.
 */
export function nextBackTo({
  pathname,
  current,
  previous,
  modes,
}: {
  pathname: string;
  /** `pathname + search + hash`. */
  current: string;
  previous: string | undefined;
  modes: readonly { pathPrefix: string }[];
}): string {
  if (resolveSidebarMode({ pathname, modes }) === undefined) return current;
  return previous ?? BACK_TO_APP_FALLBACK;
}

/**
 * The level-1 group a reveal request must unfold: the one whose children hold
 * the anchored `nav:route:<id>` entry. Level-1 (`nav:node:`) and settings
 * entries sit in no foldable group, so they name none. Pure.
 */
export function revealGroupOf<R extends { id: string }>({
  roots,
  anchor,
}: {
  roots: readonly SidebarRoot<R>[];
  anchor: string;
}): IaNodeId | undefined {
  const target = revealTarget({ anchor });
  if (target?.kind !== "route") return undefined;
  return roots.find((root) =>
    root.children.some((child) => child.id === target.id),
  )?.id;
}

/**
 * Whether the anchored entry exists only in the docked LIST (a child entry),
 * not in the 88px rail (whose children live in hover flyouts). A reveal of
 * such an entry shows the list for its duration. Pure.
 */
export function revealNeedsDockedList({
  anchor,
}: {
  anchor: string | undefined;
}): boolean {
  return anchor !== undefined && revealTarget({ anchor })?.kind === "route";
}

/**
 * Whether the anchored entry belongs to the app's own list, which a sidebar
 * mode (Settings) replaces: a level-1 entry, Settings itself or a child page.
 * Pure.
 */
export function revealNeedsAppList({
  anchor,
}: {
  anchor: string | undefined;
}): boolean {
  if (anchor === undefined) return false;
  const kind = revealTarget({ anchor })?.kind;
  return kind === "route" || kind === "node";
}
