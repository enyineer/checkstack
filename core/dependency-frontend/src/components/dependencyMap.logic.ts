import {
  autoLayout,
  sugiyamaLayout,
  type DependencyEdgeInput,
  type NodePositionMap,
  type NodeStatus,
  type SavedNodePosition,
} from "./dependencyDisplay.logic";

/**
 * What the dependency map shows and where it opens. Systems without any
 * dependency are not drawn: they would fill the canvas and push the systems
 * that matter out of view. Pure.
 */

/** How the page shows the dependencies. */
export type DependencyView = "map" | "list";

/** URL parameter of the view. */
export const VIEW_PARAM = "view";

/** The view to show: what the URL says, else the list on a phone. */
export function resolveView({
  param,
  isMobile,
}: {
  param: string | null;
  isMobile: boolean;
}): DependencyView {
  if (param === "map" || param === "list") return param;
  return isMobile ? "list" : "map";
}

/** Ids of the systems that have at least one dependency in either direction. */
export function connectedSystemIds({
  edges,
}: {
  edges: readonly DependencyEdgeInput[];
}): Set<string> {
  return new Set(edges.flatMap((edge) => [edge.source, edge.target]));
}

function split({
  systemIds,
  edges,
}: {
  systemIds: readonly string[];
  edges: readonly DependencyEdgeInput[];
}): { connected: string[]; unconnected: string[] } {
  const ids = connectedSystemIds({ edges });
  return {
    connected: systemIds.filter((id) => ids.has(id)),
    unconnected: systemIds.filter((id) => !ids.has(id)),
  };
}

/**
 * A place for every system: placed boxes stay, new connected ones are laid
 * out first and the unconnected ones after them, so the hidden boxes leave no
 * gap between the visible ones.
 */
export function mapLayout({
  systemIds,
  placed,
  edges,
}: {
  systemIds: readonly string[];
  placed: readonly SavedNodePosition[];
  edges: readonly DependencyEdgeInput[];
}): NodePositionMap {
  const { connected, unconnected } = split({ systemIds, edges });
  const first = autoLayout({
    systemIds: connected,
    savedPositions: [...placed],
    edges: [...edges],
  });
  return autoLayout({
    systemIds: unconnected,
    savedPositions: [...first].map(([systemId, position]) => ({
      systemId,
      ...position,
    })),
    edges: [],
  });
}

/**
 * The boxes that keep their place: what was saved, and what the user sees now.
 * A hidden box counts only when it was saved. Its place was made up for a
 * system without dependencies and would tear the map apart once it has one.
 */
export function placedPositions({
  saved,
  nodes,
}: {
  saved: readonly SavedNodePosition[];
  nodes: readonly {
    id: string;
    hidden?: boolean;
    position: { x: number; y: number };
  }[];
}): SavedNodePosition[] {
  const placed = new Map(saved.map((entry) => [entry.systemId, entry]));
  for (const { id, hidden, position } of nodes) {
    if (!hidden) placed.set(id, { systemId: id, x: position.x, y: position.y });
  }
  return [...placed.values()];
}

/** The automatic layout of all systems, whatever was placed by hand before. */
export function resetMapLayout({
  systemIds,
  edges,
}: {
  systemIds: readonly string[];
  edges: readonly DependencyEdgeInput[];
}): NodePositionMap {
  const { connected } = split({ systemIds, edges });
  const laid = sugiyamaLayout({ systemIds: connected, edges: [...edges] });
  return mapLayout({
    systemIds,
    placed: [...laid].map(([systemId, position]) => ({ systemId, ...position })),
    edges,
  });
}

/** Below this zoom the text in a box is hard to read. */
export const READABLE_ZOOM = 0.7;

/** Free space around the first view, as a share of its size. */
export const FIRST_VIEW_PADDING = 0.1;

/** One drawn box, in the coordinates of the canvas. */
export interface MapBox {
  id: string;
  status: NodeStatus;
  x: number;
  y: number;
  width: number;
  height: number;
}

const STATUS_RANK: Record<NodeStatus, number> = {
  down: 0,
  degraded: 1,
  nodata: 2,
  operational: 3,
};

/** The zoom at which all boxes fit the canvas. */
export function fitZoom({
  boxes,
  canvas,
}: {
  boxes: readonly MapBox[];
  canvas: { width: number; height: number };
}): number {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  const room = 1 + FIRST_VIEW_PADDING;
  return Math.min(
    canvas.width / ((right - left) * room),
    canvas.height / ((bottom - top) * room),
  );
}

/**
 * The boxes the map opens on: all of them when they stay readable, otherwise
 * the worst system and as many others as fit around it at a readable size.
 * Failing systems are tried first, then the direct neighbors of failing ones,
 * then the rest. The rest of the map is a drag away.
 */
export function firstViewIds({
  boxes,
  edges,
  canvas,
}: {
  boxes: readonly MapBox[];
  edges: readonly DependencyEdgeInput[];
  canvas: { width: number; height: number };
}): string[] {
  if (boxes.length === 0) return [];
  const failing = new Set(
    boxes.filter((box) => STATUS_RANK[box.status] < 2).map((box) => box.id),
  );
  const besideFailing = new Set(
    edges.flatMap((edge) => [
      ...(failing.has(edge.source) ? [edge.target] : []),
      ...(failing.has(edge.target) ? [edge.source] : []),
    ]),
  );
  const rank = (box: MapBox) => {
    if (failing.has(box.id)) return STATUS_RANK[box.status];
    return besideFailing.has(box.id) ? 2 : 3;
  };
  const [first, ...others] = boxes.toSorted((a, b) => rank(a) - rank(b));
  const shown = [first];
  for (const box of others) {
    if (fitZoom({ boxes: [...shown, box], canvas }) >= READABLE_ZOOM) {
      shown.push(box);
    }
  }
  return shown.map((box) => box.id);
}

/** One system of the list view with its direct neighbors. */
export interface DependencyListRow {
  id: string;
  status: NodeStatus;
  dependsOn: string[];
  usedBy: string[];
}

/** The connected systems for the list view: worst first, then by name. */
export function dependencyListRows({
  systems,
  edges,
}: {
  systems: readonly { id: string; name: string; status: NodeStatus }[];
  edges: readonly DependencyEdgeInput[];
}): DependencyListRow[] {
  const connected = connectedSystemIds({ edges });
  return systems
    .filter((system) => connected.has(system.id))
    .toSorted(
      (a, b) =>
        STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
        a.name.localeCompare(b.name),
    )
    .map(({ id, status }) => ({
      id,
      status,
      dependsOn: edges.filter((edge) => edge.source === id).map((edge) => edge.target),
      usedBy: edges.filter((edge) => edge.target === id).map((edge) => edge.source),
    }));
}
