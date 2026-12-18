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

/** Drop edges (and end-port marks) on outputs a node no longer has, and edges to nodes that are gone. */
export function pruneGraph({
  graph,
  catalog,
}: {
  graph: FlowGraph;
  catalog: FlowNodeCatalog;
}): FlowGraph {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const nodes = graph.nodes.map((node): FlowNode => {
    if (node.endPorts === undefined) return node;
    const valid = portsOf({ node, catalog });
    const endPorts = node.endPorts.filter((port) => valid.has(port));
    return endPorts.length === node.endPorts.length
      ? node
      : { ...node, endPorts };
  });
  const edges = graph.edges.filter((edge) => {
    const source = byId.get(edge.from.nodeId);
    return (
      source !== undefined &&
      portsOf({ node: source, catalog }).has(edge.from.port) &&
      byId.has(edge.to)
    );
  });
  return { ...graph, nodes, edges };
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
  return { ...unmarkEnd({ graph, nodeId, port }), edges };
}

/** Remove the connection (and any hang-up mark) of an output: it is then unconnected, an error until fixed. */
export function disconnect({
  graph,
  nodeId,
  port,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
}): FlowGraph {
  return unmarkEnd({
    graph: {
      ...graph,
      edges: graph.edges.filter(
        (edge) => !(edge.from.nodeId === nodeId && edge.from.port === port),
      ),
    },
    nodeId,
    port,
  });
}

function unmarkEnd({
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
    nodes: graph.nodes.map((node) =>
      node.id === nodeId && node.endPorts?.includes(port)
        ? {
            ...node,
            endPorts: node.endPorts.filter((candidate) => candidate !== port),
          }
        : node,
    ),
  };
}

/** Make an output end the call (explicit hang up): its connection is removed and the end is recorded. */
export function endAt({
  graph,
  nodeId,
  port,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
}): FlowGraph {
  const disconnected = disconnect({ graph, nodeId, port });
  return {
    ...disconnected,
    nodes: disconnected.nodes.map((node) =>
      node.id === nodeId && !node.endPorts?.includes(port)
        ? { ...node, endPorts: [...(node.endPorts ?? []), port] }
        : node,
    ),
  };
}

/** Where an output leads: a node id, "end" (explicit hang up) or undefined (not connected). */
export function destinationOf({
  graph,
  nodeId,
  port,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
}): string | "end" | undefined {
  const edge = graph.edges.find(
    (candidate) =>
      candidate.from.nodeId === nodeId && candidate.from.port === port,
  );
  if (edge) return edge.to;
  const node = graph.nodes.find((candidate) => candidate.id === nodeId);
  return node?.endPorts?.includes(port) ? "end" : undefined;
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

export const COLUMN_WIDTH = 340;
const ROW_GAP = 40;

/** A rough height so a tall node (many outputs) does not overlap the next one in its column. */
function estimatedHeight({
  node,
  catalog,
}: {
  node: FlowNode;
  catalog: FlowNodeCatalog;
}): number {
  return 96 + outputPortsOf({ node, catalog }).length * 30;
}

/**
 * Lay the graph out in columns by distance from the entry (left to right).
 * Deterministic: the same graph always gets the same positions.
 */
export function autoLayout({
  graph,
  catalog,
}: {
  graph: FlowGraph;
  catalog: FlowNodeCatalog;
}): FlowGraph {
  const order = outlineOrder({ graph, catalog });
  const depth = new Map<string, number>();
  if (order[0] !== undefined) depth.set(graph.entryNodeId, 0);
  const queue = depth.size > 0 ? [graph.entryNodeId] : [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const edge of graph.edges) {
      if (edge.from.nodeId === id && !depth.has(edge.to)) {
        depth.set(edge.to, (depth.get(id) ?? 0) + 1);
        queue.push(edge.to);
      }
    }
  }
  const lastDepth = Math.max(-1, ...depth.values());
  // Unreached nodes go to one extra column after the connected part.
  const columnOf = (id: string) => depth.get(id) ?? lastDepth + 1;
  const nextY = new Map<number, number>();
  const positions = new Map<string, NodePosition>();
  for (const id of order) {
    const node = graph.nodes.find((candidate) => candidate.id === id)!;
    const column = columnOf(id);
    const y = nextY.get(column) ?? 0;
    positions.set(id, { x: column * COLUMN_WIDTH, y });
    nextY.set(column, y + estimatedHeight({ node, catalog }) + ROW_GAP);
  }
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
