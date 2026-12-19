import { fillRoutePath } from "@checkstack/common";
import type { NavTarget } from "@checkstack/navigation-common";

/** The route fields target resolution reads (structural, for tests). */
export interface TargetRoute {
  id: string;
  path: string;
  recent?: true | { resourceType: string; idParam: string };
}

/**
 * The star / recent target for the page the user is on, or undefined when
 * the route does not opt in (`recent` on the route). A resource route yields
 * a resource target (so the label follows renames); any other opted-in route
 * yields a page target with its params and query string. Pure.
 */
export function targetForPage({
  route,
  params,
  search,
}: {
  route: TargetRoute | undefined;
  params: Record<string, string>;
  search: string;
}): NavTarget | undefined {
  if (route?.recent === undefined) return undefined;
  if (route.recent === true) {
    const cleanSearch = search.replace(/^\?/, "");
    return {
      kind: "page",
      routeId: route.id,
      ...(Object.keys(params).length > 0 ? { params } : {}),
      ...(cleanSearch.length > 0 ? { search: cleanSearch } : {}),
    };
  }
  const resourceId = params[route.recent.idParam];
  if (resourceId === undefined || resourceId.length === 0) return undefined;
  return {
    kind: "resource",
    resourceType: route.recent.resourceType,
    resourceId,
  };
}

/**
 * Where a starred / recent item links to, or undefined when no registered
 * route can open it (its plugin is gone, or the route stopped opting in).
 * Resource targets open on the route that declares that resource type. Pure.
 */
export function hrefForTarget({
  target,
  routes,
}: {
  target: NavTarget;
  routes: readonly TargetRoute[];
}): string | undefined {
  if (target.kind === "page") {
    const route = routes.find((candidate) => candidate.id === target.routeId);
    if (!route) return undefined;
    const encoded = Object.fromEntries(
      Object.entries(target.params ?? {}).map(([key, value]) => [
        key,
        encodeURIComponent(value),
      ]),
    );
    const path = fillRoutePath({ path: route.path, params: encoded });
    if (path.split("/").some((segment) => segment.startsWith(":"))) {
      return undefined;
    }
    return target.search ? `${path}?${target.search}` : path;
  }
  const route = routes.find(
    (candidate) =>
      typeof candidate.recent === "object" &&
      candidate.recent.resourceType === target.resourceType,
  );
  if (!route || typeof route.recent !== "object") return undefined;
  return fillRoutePath({
    path: route.path,
    params: { [route.recent.idParam]: encodeURIComponent(target.resourceId) },
  });
}
