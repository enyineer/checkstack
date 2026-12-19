import type { FlowEdge, FlowGraph, FlowNode, NodePosition } from "./call-flow";
import { outputPortsOf, type FlowNodeCatalog } from "./flow-node-type";

/**
 * Pure edits of a flow graph, shared by both editors (canvas and outline) so
 * they cannot disagree about what "delete a node" or "connect an output"
 * means. Every function returns a new graph; none mutates its input. What a
 * node's outputs are comes from the node types in `catalog`.
 */

/** A node id that is free in `graph`: `ask`, `ask-2`, `ask-3`, ... */
export function uniqueNodeId({
  graph,
  base,
}: {
  graph: Pick<FlowGraph, "nodes">;
  base: string;
}): string {
  const taken = new Set(graph.nodes.map((node) => node.id));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * A new node of `type` with the node type's defaults and a free id. `variantKey`
 * picks one of the type's variants (an `action` node that acknowledges).
 */
export function newFlowNode({
  type,
  variantKey,
  graph,
  catalog,
}: {
  type: string;
  variantKey?: string;
  graph: Pick<FlowGraph, "nodes">;
  catalog: FlowNodeCatalog;
}): FlowNode {
  const info = catalog.get({ type });
  if (!info) throw new Error(`Unknown flow node type "${type}"`);
  const variant =
    variantKey === undefined
      ? undefined
      : info.variants.find((candidate) => candidate.key === variantKey);
  const id = uniqueNodeId({ graph, base: variant?.idBase ?? info.idBase });
  return {
    id,
    type,
    ...(info.configVersion > 1 ? { configVersion: info.configVersion } : {}),
    ...structuredClone(info.defaultConfig),
    ...structuredClone(variant?.config ?? {}),
  };
}

function portsOf({
  node,
  catalog,
}: {
  node: FlowNode;
  catalog: FlowNodeCatalog;
}): Set<string> {
  return new Set(outputPortsOf({ node, catalog }).map((port) => port.port));
}

/** Drop edges on outputs a node no longer has, and edges to nodes that are gone. */
export function pruneGraph({
  graph,
  catalog,
}: {
  graph: FlowGraph;
  catalog: FlowNodeCatalog;
}): FlowGraph {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const edges = graph.edges.filter((edge) => {
    const source = byId.get(edge.from.nodeId);
    return (
      source !== undefined &&
      portsOf({ node: source, catalog }).has(edge.from.port) &&
      byId.has(edge.to)
    );
  });
  return { ...graph, edges };
}

export function addNode({
  graph,
  node,
}: {
  graph: FlowGraph;
  node: FlowNode;
}): FlowGraph {
  return { ...graph, nodes: [...graph.nodes, node] };
}

/** Replace a node by id (settings edited); connections on outputs it lost are removed. */
export function replaceNode({
  graph,
  node,
  catalog,
}: {
  graph: FlowGraph;
  node: FlowNode;
  catalog: FlowNodeCatalog;
}): FlowGraph {
  return pruneGraph({
    graph: {
      ...graph,
      nodes: graph.nodes.map((existing) =>
        existing.id === node.id ? node : existing,
      ),
    },
    catalog,
  });
}

/** Remove a node and every connection to or from it. The entry moves to the first remaining node. */
export function removeNode({
  graph,
  id,
}: {
  graph: FlowGraph;
  id: string;
}): FlowGraph {
  const nodes = graph.nodes.filter((node) => node.id !== id);
  const edges = graph.edges.filter(
    (edge) => edge.from.nodeId !== id && edge.to !== id,
  );
  const entryNodeId =
    graph.entryNodeId === id ? (nodes[0]?.id ?? "") : graph.entryNodeId;
  return { nodes, edges, entryNodeId };
}

/** Connect an output to a node, replacing whatever it led to (an output has one edge). */
export function connect({
  graph,
  nodeId,
  port,
  to,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
  to: string;
}): FlowGraph {
  const edges = [
    ...graph.edges.filter(
      (edge) => !(edge.from.nodeId === nodeId && edge.from.port === port),
    ),
    { from: { nodeId, port }, to },
  ];
  return { ...graph, edges };
}

/** Remove the connection of an output: it is then unconnected, an error until fixed. */
export function disconnect({
  graph,
  nodeId,
  port,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
}): FlowGraph {
  return {
    ...graph,
    edges: graph.edges.filter(
      (edge) => !(edge.from.nodeId === nodeId && edge.from.port === port),
    ),
  };
}

/** Where an output leads: a node id, or undefined (not connected). */
export function destinationOf({
  graph,
  nodeId,
  port,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
}): string | undefined {
  return graph.edges.find(
    (candidate) =>
      candidate.from.nodeId === nodeId && candidate.from.port === port,
  )?.to;
}

/** Change a node's id and every connection that used the old one. */
export function renameNodeId({
  graph,
  from,
  to,
}: {
  graph: FlowGraph;
  from: string;
  to: string;
}): FlowGraph {
  const rename = (id: string) => (id === from ? to : id);
  return {
    nodes: graph.nodes.map((node) =>
      node.id === from ? { ...node, id: to } : node,
    ),
    edges: graph.edges.map((edge): FlowEdge => ({
      from: { nodeId: rename(edge.from.nodeId), port: edge.from.port },
      to: rename(edge.to),
    })),
    entryNodeId: rename(graph.entryNodeId),
  };
}

/** Node ids in flow order: the entry, then breadth-first along the outputs, then unreached nodes. */
export function outlineOrder({
  graph,
  catalog,
}: {
  graph: FlowGraph;
  catalog: FlowNodeCatalog;
}): string[] {
  const known = new Set(graph.nodes.map((node) => node.id));
  const seen = new Set<string>();
  const order: string[] = [];
  const queue = [graph.entryNodeId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (!known.has(id) || seen.has(id)) continue;
    seen.add(id);
    order.push(id);
    const node = graph.nodes.find((candidate) => candidate.id === id)!;
    for (const { port } of outputPortsOf({ node, catalog })) {
      const target = graph.edges.find(
        (edge) => edge.from.nodeId === id && edge.from.port === port,
      )?.to;
      if (target !== undefined) queue.push(target);
    }
  }
  return [
    ...order,
    ...graph.nodes.map((node) => node.id).filter((id) => !seen.has(id)),
  ];
}

/** Width of a node card in the editor (the layout keeps its columns this far apart plus a gap for edge lanes). */
export const NODE_CARD_WIDTH = 260;
const LAYER_GAP = 160;
export const COLUMN_WIDTH = NODE_CARD_WIDTH + LAYER_GAP;
const ROW_GAP = 72;
/** Where a card's input sits and how its rows stack, so the layout can aim edges at the right height. */
export const ESTIMATED_HEADER_HEIGHT = 64;
export const ESTIMATED_ROW_HEIGHT = 29;
export const NODE_INPUT_OFFSET = 22;

function estimatedHeight({
  node,
  catalog,
}: {
  node: FlowNode;
  catalog: FlowNodeCatalog;
}): number {
  return (
    ESTIMATED_HEADER_HEIGHT +
    outputPortsOf({ node, catalog }).length * ESTIMATED_ROW_HEIGHT
  );
}

interface LayoutEdge {
  from: string;
  to: string;
  /** Index of the output row the edge leaves from. */
  row: number;
  rows: number;
}

const mean = (values: number[]) =>
  values.length === 0
    ? undefined
    : values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Lay the graph out in layers, left to right, for readable edges: every
 * forward edge points right, the children of a node stack in the order of its
 * output rows (so edges leave and arrive without crossing), and a node sits
 * near the rows that lead to it. Loops (an edge back to an earlier node) do
 * not push anything left. Deterministic: the same graph always gets the same
 * positions. `heights` are measured card heights (an estimate otherwise).
 */
export function autoLayout({
  graph,
  catalog,
  heights,
}: {
  graph: FlowGraph;
  catalog: FlowNodeCatalog;
  heights?: Readonly<Record<string, number>>;
}): FlowGraph {
  const order = outlineOrder({ graph, catalog });
  const known = new Set(order);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const heightOf = (id: string) =>
    heights?.[id] ?? estimatedHeight({ node: nodeById.get(id)!, catalog });

  // The edges in output-row order, per node.
  const outgoing = new Map<string, LayoutEdge[]>();
  for (const id of order) {
    const node = nodeById.get(id)!;
    const ports = outputPortsOf({ node, catalog });
    const edges: LayoutEdge[] = [];
    for (const [row, port] of ports.entries()) {
      const to = graph.edges.find(
        (edge) => edge.from.nodeId === id && edge.from.port === port.port,
      )?.to;
      if (to !== undefined && known.has(to))
        edges.push({ from: id, to, row, rows: ports.length });
    }
    outgoing.set(id, edges);
  }

  // Depth-first from the entry (then from any unreached node): an edge to a
  // node still on the stack closes a loop and is left out of the layering.
  const forward: LayoutEdge[] = [];
  const visited = new Set<string>();
  const onStack = new Set<string>();
  const visitOrder: string[] = [];
  const visit = (id: string) => {
    visited.add(id);
    onStack.add(id);
    visitOrder.push(id);
    for (const edge of outgoing.get(id) ?? []) {
      if (onStack.has(edge.to)) continue;
      forward.push(edge);
      if (!visited.has(edge.to)) visit(edge.to);
    }
    onStack.delete(id);
  };
  for (const id of order) if (!visited.has(id)) visit(id);

  // Longest path from the roots: a node sits right of everything leading to it.
  const layerOf = new Map<string, number>(order.map((id) => [id, 0]));
  for (let pass = 0; pass < order.length; pass += 1) {
    let changed = false;
    for (const edge of forward) {
      const wanted = layerOf.get(edge.from)! + 1;
      if (wanted > layerOf.get(edge.to)!) {
        layerOf.set(edge.to, wanted);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const layerCount = Math.max(-1, ...layerOf.values()) + 1;
  const layers: string[][] = Array.from({ length: layerCount }, () => []);
  for (const id of visitOrder) layers[layerOf.get(id)!]!.push(id);

  const parentsOf = new Map<string, LayoutEdge[]>();
  for (const edge of forward)
    parentsOf.set(edge.to, [...(parentsOf.get(edge.to) ?? []), edge]);
  const childrenOf = new Map<string, LayoutEdge[]>();
  for (const edge of forward)
    childrenOf.set(edge.from, [...(childrenOf.get(edge.from) ?? []), edge]);

  // Reduce crossings: order each layer by the mean position of its neighbours,
  // a parent's rows spreading its children in row order.
  const rank = new Map<string, number>();
  const refreshRanks = () => {
    for (const layer of layers)
      for (const [index, id] of layer.entries()) rank.set(id, index);
  };
  refreshRanks();
  const sweep = ({
    layer,
    edgesOf,
    otherEnd,
  }: {
    layer: string[];
    edgesOf: Map<string, LayoutEdge[]>;
    otherEnd: (edge: LayoutEdge) => string;
  }) => {
    const keyOf = (id: string) => {
      const edges = edgesOf.get(id) ?? [];
      if (edges.length === 0) return rank.get(id)!;
      const total = edges.reduce(
        (sum, edge) =>
          sum + rank.get(otherEnd(edge))! + (edge.row + 0.5) / edge.rows - 0.5,
        0,
      );
      return total / edges.length;
    };
    const keys = new Map(layer.map((id) => [id, keyOf(id)]));
    layer.sort(
      (a, b) => keys.get(a)! - keys.get(b)! || rank.get(a)! - rank.get(b)!,
    );
    refreshRanks();
  };
  // Order each layer from the left, parents first: the children of a card then
  // follow the order of its output rows, which is what keeps lines apart.
  for (let index = 1; index < layers.length; index += 1)
    sweep({
      layer: layers[index]!,
      edgesOf: parentsOf,
      otherEnd: (edge) => edge.from,
    });

  // Vertical placement: stack each layer, then pull nodes toward the rows they
  // connect to while keeping the order and the gap.
  const top = new Map<string, number>();
  for (const layer of layers) {
    let y = 0;
    for (const id of layer) {
      top.set(id, y);
      y += heightOf(id) + ROW_GAP;
    }
  }
  const portY = ({ edge }: { edge: LayoutEdge }) =>
    top.get(edge.from)! +
    ESTIMATED_HEADER_HEIGHT +
    edge.row * ESTIMATED_ROW_HEIGHT +
    ESTIMATED_ROW_HEIGHT / 2;
  const settle = ({
    layer,
    wanted,
  }: {
    layer: string[];
    wanted: (id: string) => number | undefined;
  }) => {
    let floor = Number.NEGATIVE_INFINITY;
    for (const id of layer) {
      const desired = wanted(id) ?? top.get(id)!;
      const y = Math.max(desired, floor);
      top.set(id, y);
      floor = y + heightOf(id) + ROW_GAP;
    }
  };
  for (let iteration = 0; iteration < 3; iteration += 1) {
    for (let index = 1; index < layers.length; index += 1)
      settle({
        layer: layers[index]!,
        wanted: (id) => {
          const aimed = mean(
            (parentsOf.get(id) ?? []).map(
              (edge) => portY({ edge }) - NODE_INPUT_OFFSET,
            ),
          );
          return aimed;
        },
      });
    for (let index = layers.length - 2; index >= 0; index -= 1)
      settle({
        layer: layers[index]!,
        wanted: (id) =>
          mean(
            (childrenOf.get(id) ?? []).map(
              (edge) =>
                top.get(edge.to)! +
                NODE_INPUT_OFFSET -
                (ESTIMATED_HEADER_HEIGHT +
                  edge.row * ESTIMATED_ROW_HEIGHT +
                  ESTIMATED_ROW_HEIGHT / 2),
            ),
          ),
      });
  }
  const minTop = Math.min(0, ...top.values());
  const positions = new Map<string, NodePosition>();
  for (const id of order)
    positions.set(id, {
      x: layerOf.get(id)! * COLUMN_WIDTH,
      y: Math.round(top.get(id)! - minTop),
    });
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({
      ...node,
      position: positions.get(node.id) ?? node.position,
    })),
  };
}

/** Give nodes without a position one (laid out with the rest); nodes that have one keep it. */
export function ensurePositions({
  graph,
  catalog,
}: {
  graph: FlowGraph;
  catalog: FlowNodeCatalog;
}): FlowGraph {
  if (graph.nodes.every((node) => node.position !== undefined)) return graph;
  const laidOut = autoLayout({ graph, catalog });
  return {
    ...graph,
    nodes: graph.nodes.map((node, index) => ({
      ...node,
      position: node.position ?? laidOut.nodes[index]!.position,
    })),
  };
}

/**
 * Where a node added by hand goes: one column right of `near` (or of the
 * rightmost node), moved down until it does not sit on another node.
 */
export function freePosition({
  graph,
  near,
}: {
  graph: FlowGraph;
  near?: string;
}): NodePosition {
  const positioned = graph.nodes.flatMap((node) =>
    node.position ? [node.position] : [],
  );
  const anchor = graph.nodes.find((node) => node.id === near)?.position;
  const x = anchor
    ? anchor.x + COLUMN_WIDTH
    : Math.max(-COLUMN_WIDTH, ...positioned.map((position) => position.x)) +
      COLUMN_WIDTH;
  let y = anchor?.y ?? 0;
  const taken = (candidate: number) =>
    positioned.some(
      (position) =>
        Math.abs(position.x - x) < COLUMN_WIDTH / 2 &&
        Math.abs(position.y - candidate) < 160,
    );
  while (taken(y)) y += 180;
  return { x, y };
}
