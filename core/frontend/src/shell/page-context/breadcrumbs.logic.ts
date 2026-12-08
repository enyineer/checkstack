import { IA_LEVEL1, IA_SETTINGS, fillRoutePath } from "@checkstack/common";
import { iaTrail, type IaTree } from "@checkstack/frontend-api";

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
}

function trimSlash(path: string): string {
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/**
 * Breadcrumbs from the IA tree (never from history): level-1 node ->
 * settings section -> ancestor routes -> current page. Ancestor links fill
 * their params from the current match by name (e.g. `systemId`); an ancestor
 * whose params cannot be filled is shown unlinked. Runtime labels (a
 * system's name) replace the static `ia.label`. Shell pages (Home, the
 * landings, the Settings landing) get a single crumb. Pure.
 */
export function buildBreadcrumbs({
  tree,
  routeId,
  pathname,
  params,
  labels,
  inserted = [],
}: {
  tree: IaTree;
  routeId: string | undefined;
  pathname: string;
  params: Record<string, string>;
  /** Runtime labels by route id. */
  labels: Record<string, string>;
  /** Crumbs a page inserts before the current page (e.g. a system's group). */
  inserted?: readonly ShellCrumb[];
}): ShellCrumb[] {
  if (routeId === undefined) {
    const path = trimSlash(pathname);
    const node = [...IA_LEVEL1, IA_SETTINGS].find(
      (candidate) => trimSlash(candidate.landing) === path,
    );
    return node ? [{ label: node.label }] : [];
  }
  const trail = iaTrail({ tree, routeId });
  const crumbs: ShellCrumb[] = trail.map((item) => {
    if (item.kind === "node") {
      return item.path === undefined
        ? { label: item.label }
        : { label: item.label, to: item.path };
    }
    const label = labels[item.id] ?? item.label;
    const filled = fillRoutePath({
      path: item.path,
      params: encodeRouteParams(params),
    });
    return filled.includes("/:") ? { label } : { label, to: filled };
  });
  // Page-inserted crumbs sit between the trail and the current page.
  if (inserted.length > 0 && crumbs.length > 0) {
    crumbs.splice(-1, 0, ...inserted);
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
  return crumbs;
}
