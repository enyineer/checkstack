/**
 * The IA tree built from every registered route's `ia` placement. Pure (no
 * React): the sidebar, breadcrumbs and the palette derive from it, and the
 * registry memoizes one per version (`pluginRegistry.getIaTree()`).
 */
import {
  iaNodeLanding,
  type IaNodeId,
  type IaPlacement,
  type Text,
  resolveText,
} from "@checkstack/common";
import {
  iaNodeLabel,
  iaNodeParent,
  isIaNodeId,
  isNodePlacement,
  isRoutePlacement,
} from "@checkstack/common/host";

/** The route fields the tree reads. */
export interface IaRouteInfo {
  id: string;
  /** Absolute canonical path. */
  path: string;
  ia?: IaPlacement;
}

/** A route in the tree, with its resolved parent. */
export interface IaTreeRoute {
  id: string;
  path: string;
  /** Plain string or message ref; resolve with `useText()` to render. */
  label: Text;
  placement: IaPlacement | undefined;
  /** Set when the route attaches to a node (level-1 or settings section). */
  parentNode?: IaNodeId;
  /** Set when the route is a child page of another route. */
  parentRoute?: string;
  /** Shown as a child entry under its node. */
  listed: boolean;
  order: number;
}

export interface IaTree {
  routes: ReadonlyMap<string, IaTreeRoute>;
  /** Listed routes per node, ordered by `order`, then label. */
  childrenOfNode: ReadonlyMap<IaNodeId, readonly IaTreeRoute[]>;
}

/** One crumb of a trail: a node or a route. */
export type IaTrailItem =
  | { kind: "node"; id: IaNodeId; label: Text; path?: string }
  | { kind: "route"; id: string; label: Text; path: string };

export function buildIaTree({
  routes,
}: {
  routes: readonly IaRouteInfo[];
}): IaTree {
  const byId = new Map<string, IaTreeRoute>();
  const children = new Map<IaNodeId, IaTreeRoute[]>();

  for (const route of routes) {
    const ia = route.ia;
    const entry: IaTreeRoute = {
      id: route.id,
      path: route.path,
      label: ia && "label" in ia ? ia.label : route.id,
      placement: ia,
      listed: false,
      order: 0,
    };
    if (isNodePlacement(ia) && isIaNodeId(ia.parent)) {
      entry.parentNode = ia.parent;
      entry.listed = ia.listed !== false;
      entry.order = ia.order ?? 0;
    } else if (isRoutePlacement(ia)) {
      entry.parentRoute = ia.parentRoute;
    }
    byId.set(route.id, entry);
    if (entry.listed && entry.parentNode !== undefined) {
      const list = children.get(entry.parentNode);
      if (list) list.push(entry);
      else children.set(entry.parentNode, [entry]);
    }
  }

  const sorted = new Map<IaNodeId, readonly IaTreeRoute[]>();
  for (const [node, list] of children) {
    sorted.set(
      node,
      list.toSorted(
        (a, b) =>
          a.order - b.order ||
          resolveText(a.label).localeCompare(resolveText(b.label)),
      ),
    );
  }

  return { routes: byId, childrenOfNode: sorted };
}

/**
 * The route chain from `routeId` up to its node-attached ancestor, current
 * route first. Stops at an unknown parent or a cycle (a cycle is a declaration
 * error `check:ia` reports; the UI degrades instead of looping).
 */
export function iaRouteChain({
  tree,
  routeId,
}: {
  tree: IaTree;
  routeId: string;
}): IaTreeRoute[] {
  const chain: IaTreeRoute[] = [];
  const seen = new Set<string>();
  let current = tree.routes.get(routeId);
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    current =
      current.parentRoute === undefined
        ? undefined
        : tree.routes.get(current.parentRoute);
  }
  return chain;
}

/**
 * Breadcrumb trail for a route, root first: level-1 node -> settings section
 * (if any) -> ancestor routes -> the route itself.
 */
export function iaTrail({
  tree,
  routeId,
}: {
  tree: IaTree;
  routeId: string;
}): IaTrailItem[] {
  const chain = iaRouteChain({ tree, routeId });
  if (chain.length === 0) return [];
  const top = chain.at(-1);
  const nodes: IaTrailItem[] = [];
  let node = top?.parentNode;
  while (node !== undefined) {
    nodes.unshift({
      kind: "node",
      id: node,
      label: iaNodeLabel(node),
      ...(iaNodeLanding(node) === undefined
        ? {}
        : { path: iaNodeLanding(node) }),
    });
    node = iaNodeParent(node);
  }
  const routeItems: IaTrailItem[] = chain
    .toReversed()
    .map((route) => ({
      kind: "route",
      id: route.id,
      label: route.label,
      path: route.path,
    }));
  return [...nodes, ...routeItems];
}

/** The level-1 node a route ultimately sits under, if any. */
export function iaRootOf({
  tree,
  routeId,
}: {
  tree: IaTree;
  routeId: string;
}): IaNodeId | undefined {
  const first = iaTrail({ tree, routeId })[0];
  return first?.kind === "node" ? first.id : undefined;
}

/**
 * The nearest LISTED route at or above `routeId` (the sidebar entry to
 * highlight), optionally restricted to the entries the user can see.
 */
export function listedAncestorOf({
  tree,
  routeId,
  visible,
}: {
  tree: IaTree;
  routeId: string;
  visible?: ReadonlySet<string>;
}): string | undefined {
  for (const route of iaRouteChain({ tree, routeId })) {
    if (route.listed && (visible === undefined || visible.has(route.id))) {
      return route.id;
    }
  }
  return undefined;
}
