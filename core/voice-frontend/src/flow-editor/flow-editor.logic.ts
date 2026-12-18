import {
  addNode,
  connect,
  destinationOf,
  disconnect,
  endAt,
  freePosition,
  newFlowNode,
  nodeTitle,
  outlineOrder,
  outputPortsOf,
  paletteItemOf,
  type FlowGraph,
  type FlowIssue,
  type FlowNode,
  type FlowPort,
  type PaletteItem,
} from "@checkstack/voice-common";
import { nodeSummary, type FlowNodeTypes } from "./node-types";

// ---------------------------------------------------------------------------
// Where an output goes: one vocabulary for the canvas panel, the node
// inspector and the phone outline.
// ---------------------------------------------------------------------------

export type DestinationChoice =
  | { kind: "node"; id: string }
  | { kind: "end" }
  | { kind: "none" }
  | { kind: "new"; item: string };

export function encodeChoice({
  choice,
}: {
  choice: DestinationChoice;
}): string {
  switch (choice.kind) {
    case "node": {
      return `node:${choice.id}`;
    }
    case "new": {
      return `new:${choice.item}`;
    }
    default: {
      return choice.kind;
    }
  }
}

export function decodeChoice({ value }: { value: string }): DestinationChoice {
  if (value.startsWith("node:"))
    return { kind: "node", id: value.slice("node:".length) };
  if (value.startsWith("new:"))
    return { kind: "new", item: value.slice("new:".length) };
  return value === "end" ? { kind: "end" } : { kind: "none" };
}

/** The value of the picker for an output: where it goes now. */
export function currentChoice({
  graph,
  nodeId,
  port,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
}): DestinationChoice {
  const destination = destinationOf({ graph, nodeId, port });
  if (destination === undefined) return { kind: "none" };
  return destination === "end"
    ? { kind: "end" }
    : { kind: "node", id: destination };
}

export interface NodeOption {
  id: string;
  label: string;
}

/** The nodes an output can lead to, labelled so two nodes of one kind are told apart. */
export function nodeOptions({
  graph,
  locale,
  nodeTypes,
}: {
  graph: FlowGraph;
  locale: string;
  nodeTypes: FlowNodeTypes;
}): NodeOption[] {
  return outlineOrder({ graph, catalog: nodeTypes.catalog }).flatMap((id) => {
    const node = graph.nodes.find((candidate) => candidate.id === id);
    if (!node) return [];
    const summary = nodeSummary({ node, locale, nodeTypes });
    return [
      {
        id,
        label: `${id}: ${nodeTitle({ node, catalog: nodeTypes.catalog })}${summary ? ` - ${truncate({ text: summary, max: 36 })}` : ""}`,
      },
    ];
  });
}

export function truncate({ text, max }: { text: string; max: number }): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}...`;
}

/**
 * Apply a destination choice to an output: connect it to a node, make it end
 * the call, leave it unconnected, or create a new node and connect to that.
 * Returns the new graph and the id of a node it created.
 */
export function applyDestination({
  graph,
  nodeId,
  port,
  choice,
  nodeTypes,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
  choice: DestinationChoice;
  nodeTypes: FlowNodeTypes;
}): { graph: FlowGraph; createdId?: string } {
  switch (choice.kind) {
    case "node": {
      return { graph: connect({ graph, nodeId, port, to: choice.id }) };
    }
    case "end": {
      return { graph: endAt({ graph, nodeId, port }) };
    }
    case "none": {
      return { graph: disconnect({ graph, nodeId, port }) };
    }
    case "new": {
      const item = paletteItemOf({
        catalog: nodeTypes.catalog,
        key: choice.item,
      });
      if (!item) return { graph };
      const created = createNode({ graph, item, near: nodeId, nodeTypes });
      return {
        graph: connect({
          graph: addNode({ graph, node: created }),
          nodeId,
          port,
          to: created.id,
        }),
        createdId: created.id,
      };
    }
  }
}

/** A new node for a palette item, positioned in a free spot (next to `near` when given). */
export function createNode({
  graph,
  item,
  near,
  nodeTypes,
}: {
  graph: FlowGraph;
  item: PaletteItem;
  near?: string;
  nodeTypes: FlowNodeTypes;
}): FlowNode {
  const node = newFlowNode({
    type: item.type,
    graph,
    catalog: nodeTypes.catalog,
    ...(item.variantKey ? { variantKey: item.variantKey } : {}),
  });
  return {
    ...node,
    position: freePosition({ graph, ...(near ? { near } : {}) }),
  };
}

/** Where an output goes in words: a node id, "Hang up" or "Not connected". */
export function destinationLabelOf({
  graph,
  nodeId,
  port,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
}): string {
  const destination = currentChoice({ graph, nodeId, port });
  return destination.kind === "node"
    ? destination.id
    : destination.kind === "end"
      ? "Hang up"
      : "Not connected";
}

/** One output row of a node as the editors show it. */
export interface OutputRow extends FlowPort {
  destination: DestinationChoice;
  /** Human text for the destination: "acknowledge", "Hang up", "Not connected". */
  destinationLabel: string;
  issue?: FlowIssue;
}

export function outputRows({
  graph,
  node,
  issues,
  nodeTypes,
}: {
  graph: FlowGraph;
  node: FlowNode;
  issues: readonly FlowIssue[];
  nodeTypes: FlowNodeTypes;
}): OutputRow[] {
  return outputPortsOf({ node, catalog: nodeTypes.catalog }).map((port) => {
    const destination = currentChoice({
      graph,
      nodeId: node.id,
      port: port.port,
    });
    const issue = issues.find(
      (candidate) =>
        candidate.nodeId === node.id && candidate.port === port.port,
    );
    return {
      ...port,
      destination,
      destinationLabel: destinationLabelOf({
        graph,
        nodeId: node.id,
        port: port.port,
      }),
      ...(issue ? { issue } : {}),
    };
  });
}

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

export function issuesByNode({
  issues,
}: {
  issues: readonly FlowIssue[];
}): Map<string, FlowIssue[]> {
  const byNode = new Map<string, FlowIssue[]>();
  for (const issue of issues) {
    if (issue.nodeId === undefined) continue;
    byNode.set(issue.nodeId, [...(byNode.get(issue.nodeId) ?? []), issue]);
  }
  return byNode;
}

// ---------------------------------------------------------------------------
// Tap (or keyboard) to connect: select an output, then select a target node.
// Touch screens and keyboard users cannot drag; this is the same edit.
// ---------------------------------------------------------------------------

export interface PendingConnection {
  nodeId: string;
  port: string;
}

/** Activating an output selects it; activating the selected one again cancels. */
export function tapPort({
  pending,
  nodeId,
  port,
}: {
  pending: PendingConnection | undefined;
  nodeId: string;
  port: string;
}): PendingConnection | undefined {
  return pending?.nodeId === nodeId && pending.port === port
    ? undefined
    : { nodeId, port };
}

/** Activating a node while an output is selected connects it; with none selected nothing happens. */
export function tapNode({
  graph,
  pending,
  nodeId,
}: {
  graph: FlowGraph;
  pending: PendingConnection | undefined;
  nodeId: string;
}): {
  graph: FlowGraph;
  pending: PendingConnection | undefined;
  connected: boolean;
} {
  if (!pending) return { graph, pending, connected: false };
  return {
    graph: connect({
      graph,
      nodeId: pending.nodeId,
      port: pending.port,
      to: nodeId,
    }),
    pending: undefined,
    connected: true,
  };
}

/** Hang up at the selected output instead of connecting it to a node. */
export function tapEnd({
  graph,
  pending,
}: {
  graph: FlowGraph;
  pending: PendingConnection | undefined;
}): { graph: FlowGraph; pending: PendingConnection | undefined } {
  if (!pending) return { graph, pending };
  return {
    graph: endAt({ graph, nodeId: pending.nodeId, port: pending.port }),
    pending: undefined,
  };
}

/** The sentence announced when an output is selected (aria-live and the canvas banner). */
export function pendingMessage({
  graph,
  pending,
  nodeTypes,
}: {
  graph: FlowGraph;
  pending: PendingConnection;
  nodeTypes: FlowNodeTypes;
}): string {
  const node = graph.nodes.find((candidate) => candidate.id === pending.nodeId);
  const label = node
    ? outputPortsOf({ node, catalog: nodeTypes.catalog }).find(
        (port) => port.port === pending.port,
      )?.label
    : undefined;
  return `Choose where "${label ?? pending.port}" of ${pending.nodeId} goes: select a node, or hang up here.`;
}

// ---------------------------------------------------------------------------
// React Flow elements derived from the graph
// ---------------------------------------------------------------------------

export interface FlowCanvasNode {
  id: string;
  type: "flow";
  position: { x: number; y: number };
  selected: boolean;
  data: { nodeId: string };
}

export interface FlowCanvasEdge {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  type: "smoothstep";
  animated: boolean;
  selected: boolean;
  className?: string;
}

/** One canvas node per flow node; its id is the flow node id. */
export function toCanvasNodes({
  graph,
  selectedId,
}: {
  graph: FlowGraph;
  selectedId: string | undefined;
}): FlowCanvasNode[] {
  return graph.nodes.map((node) => ({
    id: node.id,
    type: "flow",
    position: node.position ?? { x: 0, y: 0 },
    selected: node.id === selectedId,
    data: { nodeId: node.id },
  }));
}

/** One canvas edge per connection. Edges of the selected node animate unless the device is low power. */
export function toCanvasEdges({
  graph,
  selectedId,
  isLowPower,
}: {
  graph: FlowGraph;
  selectedId: string | undefined;
  isLowPower: boolean;
}): FlowCanvasEdge[] {
  return graph.edges.map((edge) => {
    const touchesSelected =
      edge.from.nodeId === selectedId || edge.to === selectedId;
    return {
      id: `${edge.from.nodeId}#${edge.from.port}`,
      source: edge.from.nodeId,
      sourceHandle: edge.from.port,
      target: edge.to,
      type: "smoothstep",
      animated: !isLowPower && touchesSelected,
      selected: false,
    };
  });
}

/** A node's position after a drag: only a changed position rewrites the graph. */
export function moveNode({
  graph,
  id,
  position,
}: {
  graph: FlowGraph;
  id: string;
  position: { x: number; y: number };
}): FlowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) =>
      node.id === id &&
      (node.position?.x !== position.x || node.position?.y !== position.y)
        ? { ...node, position }
        : node,
    ),
  };
}
