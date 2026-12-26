import {
  IA_SETTINGS,
  fillRoutePath,
  resolveText,
  settingsRoutes,
  settingsSectionRoute,
  trimTrailingSlashes,
} from "@checkstack/common";
import { IA_LEVEL1, isExemptPlacement } from "@checkstack/common/host";
import {
  iaTrail,
  type IaTree,
  type RegisteredSettings,
} from "@checkstack/frontend-api";

function encodeRouteParams(
  params: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(params).map(([key, value]) => [
      key,
      encodeURIComponent(value),
    ]),
  );
}

/** One crumb of the shell's breadcrumb row. */
export interface ShellCrumb {
  label: string;
  /** Link target; absent for the current page and for unlinkable crumbs. */
  to?: string;
  /** Further targets this crumb stands for; the shell renders a "+N" menu. */
  more?: Array<{ label: string; to: string }>;
}

/** The page a reader goes back to: the last linked crumb above the page. Pure. */
export function parentCrumb({
  crumbs,
}: {
  crumbs: readonly ShellCrumb[];
}): { label: string; to: string } | undefined {
  for (const { label, to } of crumbs.slice(0, -1).toReversed()) {
    if (to !== undefined) return { label, to };
  }
  return undefined;
}

const NO_TABS: ReadonlySet<string> = new Set();

/**
 * The routes that are a tab of a settings page: every section with an address
 * of its own, declared by the page or contributed to it.
 */
export function settingsTabRouteIds({
  pages,
  sections,
}: RegisteredSettings): ReadonlySet<string> {
  return new Set([
    ...pages.flatMap(({ descriptor }) =>
      Object.values(settingsRoutes(descriptor).sections).map((route) => route.id),
    ),
    ...sections.flatMap(({ contribution }) => {
      const route = settingsSectionRoute(contribution);
      return route === undefined ? [] : [route.id];
    }),
  ]);
}

function trimSlash(path: string): string {
  return path.length > 1 ? trimTrailingSlashes(path) : path;
}

/**
 * Breadcrumbs from the IA tree (never from history): level-1 node ->
 * settings section -> ancestor routes -> current page. Ancestor links fill
 * their params from the current match by name (e.g. `systemId`); an ancestor
 * whose params cannot be filled is shown unlinked. Runtime labels (a
 * system's name) replace the static `ia.label`. Shell pages (Home, the
 * landings, the Settings landing) get a single crumb. Routes outside the IA
 * (`ia: { exempt }`: the sign-in flow, public pages) get NO breadcrumb row,
 * and a route without a label never renders its raw route id as a crumb: the
 * crumb is dropped and `onMissingLabel` is told (the shell warns in dev). Pure.
 */
export function buildBreadcrumbs({
  tree,
  routeId,
  pathname,
  params,
  labels,
  inserted = [],
  tabRouteIds = NO_TABS,
  onMissingLabel,
}: {
  tree: IaTree;
  routeId: string | undefined;
  pathname: string;
  params: Record<string, string>;
  /** Runtime labels by route id. */
  labels: Record<string, string>;
  /** Crumbs a page inserts right after the root crumb (e.g. a system's group). */
  inserted?: readonly ShellCrumb[];
  /**
   * Routes that are a tab of the route above them. A tab is never a crumb:
   * the page is, whichever of its addresses is open.
   */
  tabRouteIds?: ReadonlySet<string>;
  /** Called with each route id dropped because it has no label. */
  onMissingLabel?: (routeId: string) => void;
}): ShellCrumb[] {
  if (routeId === undefined) {
    const path = trimSlash(pathname);
    const node = [...IA_LEVEL1, IA_SETTINGS].find(
      (candidate) => trimSlash(candidate.landing) === path,
    );
    return node ? [{ label: resolveText(node.label) }] : [];
  }
  if (isExemptPlacement(tree.routes.get(routeId)?.placement)) return [];
  const trail = iaTrail({ tree, routeId }).filter((item) => {
    if (item.kind === "node") return true;
    // The tree falls back to the route id when `ia.label` is absent; a raw id
    // is never a crumb label.
    if (labels[item.id] === undefined && resolveText(item.label) === item.id) {
      onMissingLabel?.(item.id);
      return false;
    }
    return true;
  });
  const crumbs: ShellCrumb[] = trail.map((item) => {
    if (item.kind === "node") {
      const nodeLabel = resolveText(item.label);
      return item.path === undefined
        ? { label: nodeLabel }
        : { label: nodeLabel, to: item.path };
    }
    const label = labels[item.id] ?? resolveText(item.label);
    const filled = fillRoutePath({
      path: item.path,
      params: encodeRouteParams(params),
    });
    return filled.includes("/:") ? { label } : { label, to: filled };
  });
  // A tab folds into its page. The page's crumb keeps the tab's address, so a
  // page opened from that tab leads back to it.
  for (let index = trail.length - 1; index > 0; index--) {
    if (!tabRouteIds.has(trail[index].id)) continue;
    const [tab] = crumbs.splice(index, 1);
    crumbs[index - 1] = { ...crumbs[index - 1], ...(tab.to === undefined ? {} : { to: tab.to }) };
  }
  // The current page is never a link.
  const last = crumbs.at(-1);
  if (last) crumbs[crumbs.length - 1] = { label: last.label };
  // Drop a leading node crumb that is the same page as the next crumb
  // (e.g. "Systems / Systems" when the Systems list IS the landing).
  if (
    crumbs.length >= 2 &&
    crumbs[0].label === crumbs[1].label &&
    crumbs[0].to !== undefined &&
    trimSlash(crumbs[0].to) === trimSlash(crumbs[1].to ?? pathname)
  ) {
    crumbs.shift();
  }
  // Page-inserted crumbs sit right after the root crumb ("Systems"), so on a
  // deeper route the group still reads Systems > group > system > page.
  if (inserted.length > 0 && crumbs.length > 1) {
    crumbs.splice(1, 0, ...inserted);
  }
  // `Signals > Signals`: a page that is one view of its parent says it once.
  if (crumbs.length > 1 && crumbs.at(-1)?.label === crumbs.at(-2)?.label) {
    crumbs.pop();
    const last = crumbs.at(-1);
    if (last) crumbs[crumbs.length - 1] = { label: last.label };
  }
  return crumbs;
}
