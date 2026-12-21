import {
  addNode,
  connect,
  destinationOf,
  disconnect,
  END_CALL_NODE_TYPE,
  freePosition,
  newFlowNode,
  nodeTitle,
  FALLBACK_LOCALE,
  configOf,
  outlineOrder,
  outputPortsOf,
  paletteItemOf,
  paletteItemsOf,
  type FlowGraph,
  type FlowIssue,
  type FlowNode,
  type FlowPort,
  type PaletteItem,
} from "@checkstack/voice-common";
import { nodeSummary, type FlowNodeTypes } from "./node-types";
import { edgeIdOf } from "./flow-routing";
import type { RoutedEdgeData } from "./RoutedEdge";

// ---------------------------------------------------------------------------
// Where an output goes: one vocabulary for the canvas panel, the node
// inspector and the phone outline.
// ---------------------------------------------------------------------------

export type DestinationChoice =
  | { kind: "node"; id: string }
  | { kind: "hangup" }
  | { kind: "none" }
  | { kind: "new"; item: string };

/** The palette item that ends a call without recording a decision (the Hang up node). */
export function hangupItemOf({
  nodeTypes,
}: {
  nodeTypes: FlowNodeTypes;
}): PaletteItem | undefined {
  return paletteItemsOf({ catalog: nodeTypes.catalog }).find(
    (item) => item.type === END_CALL_NODE_TYPE,
  );
}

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
  return value === "hangup" ? { kind: "hangup" } : { kind: "none" };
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
  return { kind: "node", id: destination };
}

export interface NodeOption {
  id: string;
  label: string;
}

/** How many characters of a card's text a label quotes. */
const LABEL_EXCERPT_MAX = 30;

/** The first text a node says, in the locale (its first filled-in text field), or "". */
function nodeTextOf({
  node,
  locale,
  nodeTypes,
}: {
  node: FlowNode;
  locale: string;
  nodeTypes: FlowNodeTypes;
}): string {
  const info = nodeTypes.catalog.get({ type: node.type });
  const config = configOf({ node });
  for (const { field } of info?.textFields ?? []) {
    const texts = config[field];
    if (typeof texts !== "object" || texts === null) continue;
    const text =
      (texts as Record<string, unknown>)[locale] ??
      (texts as Record<string, unknown>)[FALLBACK_LOCALE];
    if (typeof text === "string" && text.trim() !== "") return text.trim();
  }
  return "";
}

/**
 * What a person calls a node, the same everywhere (output rows, canvas cards,
 * outline, inspector, edge announcements): its title ("Ask for a key") when no
 * other card shares it; else what it says (`Say "We could not reach you."`,
 * cut to about 30 characters); and a number only when cards still look alike
 * (`Say 2`). Never its id: ids are bookkeeping.
 */
export function nodeLabelOf({
  graph,
  id,
  locale,
  nodeTypes,
}: {
  graph: FlowGraph;
  id: string;
  locale: string;
  nodeTypes: FlowNodeTypes;
}): string {
  const node = graph.nodes.find((candidate) => candidate.id === id);
  if (!node) return "Unknown step";
  const titleOf = (candidate: FlowNode) =>
    nodeTitle({ node: candidate, catalog: nodeTypes.catalog });
  const title = titleOf(node);
  const sameTitle = graph.nodes.filter(
    (candidate) => titleOf(candidate) === title,
  );
  if (sameTitle.length === 1) return title;
  const quoted = (candidate: FlowNode) => {
    const text = nodeTextOf({ node: candidate, locale, nodeTypes });
    return text === ""
      ? title
      : `${title} "${truncate({ text, max: LABEL_EXCERPT_MAX })}"`;
  };
  const label = quoted(node);
  const same = sameTitle.filter((candidate) => quoted(candidate) === label);
  return same.length > 1 ? `${label} ${same.indexOf(node) + 1}` : label;
}

/** A connection in words for assistive technology: "Press 1 of Ask for a key to Acknowledge". */
export function edgeLabelOf({
  graph,
  source,
  port,
  target,
  locale,
  nodeTypes,
}: {
  graph: FlowGraph;
  source: string;
  port: string;
  target: string;
  locale: string;
  nodeTypes: FlowNodeTypes;
}): string {
  const node = graph.nodes.find((candidate) => candidate.id === source);
  const portLabel = node
    ? outputPortsOf({ node, catalog: nodeTypes.catalog }).find(
        (candidate) => candidate.port === port,
      )?.label
    : undefined;
  return `${portLabel ?? "Output"} of ${nodeLabelOf({ graph, id: source, locale, nodeTypes })} to ${nodeLabelOf({ graph, id: target, locale, nodeTypes })}`;
}

/** The nodes an output can lead to, labelled so two nodes of one kind are told apart. */
export function nodeOptions({
  graph,
  locale,
  nodeTypes,
  fromNodeId,
}: {
  graph: FlowGraph;
  locale: string;
  nodeTypes: FlowNodeTypes;
  /** The step whose output is being wired: its own option reads "Repeat this step". */
  fromNodeId?: string;
}): NodeOption[] {
  return outlineOrder({ graph, catalog: nodeTypes.catalog }).flatMap((id) => {
    const node = graph.nodes.find((candidate) => candidate.id === id);
    if (!node) return [];
    if (id === fromNodeId) return [{ id, label: "Repeat this step" }];
    const label = nodeLabelOf({ graph, id, locale, nodeTypes });
    // A label that already quotes the card says enough; a plain title gets a hint.
    const summary =
      label === nodeTitle({ node, catalog: nodeTypes.catalog })
        ? nodeSummary({ node, locale, nodeTypes })
        : "";
    return [
      {
        id,
        label: `${label}${summary ? ` - ${truncate({ text: summary, max: 36 })}` : ""}`,
      },
    ];
  });
}

export function truncate({ text, max }: { text: string; max: number }): string {
  return text.length <= max ? text : `${text.slice(0, max).trimEnd()}…`;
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
    case "hangup": {
      // Ending a call is a node like any other: a new Hang up node, connected, placed beside the source.
      const item = hangupItemOf({ nodeTypes });
      if (!item) return { graph };
      return applyDestination({
        graph,
        nodeId,
        port,
        choice: { kind: "new", item: item.key },
        nodeTypes,
      });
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

/** What an output that leads back to its own step says. */
export const SELF_LOOP_LABEL = "Repeats this step";

/** Where an output goes in words: the target node's label or "Not connected". */
export function destinationLabelOf({
  graph,
  nodeId,
  port,
  locale,
  nodeTypes,
}: {
  graph: FlowGraph;
  nodeId: string;
  port: string;
  locale: string;
  nodeTypes: FlowNodeTypes;
}): string {
  const destination = currentChoice({ graph, nodeId, port });
  if (destination.kind !== "node") return "Not connected";
  // A loop back to the same step reads as a repeat, not as a second question.
  if (destination.id === nodeId) return SELF_LOOP_LABEL;
  return nodeLabelOf({ graph, id: destination.id, locale, nodeTypes });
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
  locale,
  nodeTypes,
}: {
  graph: FlowGraph;
  node: FlowNode;
  issues: readonly FlowIssue[];
  locale: string;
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
        locale,
        nodeTypes,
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

/** Add a Hang up node and connect the selected output to it. */
export function tapHangup({
  graph,
  pending,
  nodeTypes,
}: {
  graph: FlowGraph;
  pending: PendingConnection | undefined;
  nodeTypes: FlowNodeTypes;
}): {
  graph: FlowGraph;
  pending: PendingConnection | undefined;
  createdId?: string;
} {
  if (!pending) return { graph, pending };
  const result = applyDestination({
    graph,
    nodeId: pending.nodeId,
    port: pending.port,
    choice: { kind: "hangup" },
    nodeTypes,
  });
  return {
    graph: result.graph,
    pending: undefined,
    ...(result.createdId ? { createdId: result.createdId } : {}),
  };
}

/** The sentence announced when an output is selected (aria-live and the canvas banner). */
export function pendingMessage({
  graph,
  pending,
  locale,
  nodeTypes,
}: {
  graph: FlowGraph;
  pending: PendingConnection;
  locale: string;
  nodeTypes: FlowNodeTypes;
}): string {
  const node = graph.nodes.find((candidate) => candidate.id === pending.nodeId);
  const label = node
    ? outputPortsOf({ node, catalog: nodeTypes.catalog }).find(
        (port) => port.port === pending.port,
      )?.label
    : undefined;
  return `Choose where "${label ?? pending.port}" of ${nodeLabelOf({ graph, id: pending.nodeId, locale, nodeTypes })} goes: select a node, or add a Hang up node.`;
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
  type: "routed";
  selected: boolean;
  /** Filled in by the canvas once the cards are measured and the edges routed. */
  data: RoutedEdgeData;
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

/**
 * One canvas edge per connection. Edges of the selected node read stronger;
 * the canvas adds the routed points and the hover or selection state.
 */
export function toCanvasEdges({
  graph,
  selectedId,
}: {
  graph: FlowGraph;
  selectedId: string | undefined;
}): FlowCanvasEdge[] {
  // A loop back to its own step is not drawn (it would wrap the whole card in
  // a dashed box): the output row says "Repeats this step" instead.
  return graph.edges
    .filter((edge) => edge.from.nodeId !== edge.to)
    .map((edge) => ({
    id: edgeIdOf({ nodeId: edge.from.nodeId, port: edge.from.port }),
    source: edge.from.nodeId,
    sourceHandle: edge.from.port,
    target: edge.to,
    type: "routed",
    selected: false,
    data: {
      points: [],
      loopBack: false,
      active: false,
      dimmed: false,
      related: edge.from.nodeId === selectedId || edge.to === selectedId,
    },
  }));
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

/**
 * Canvas height in pixels for a graph: tall enough for the cards (about 260px
 * for the tallest one) plus padding, never taller than the default, so a small
 * flow does not float in an empty band.
 */
export function canvasHeightOf({ graph }: { graph: FlowGraph }): number {
  const ys = graph.nodes.map((node) => node.position?.y ?? 0);
  if (ys.length === 0) return 320;
  const extent = Math.max(...ys) - Math.min(...ys) + 280;
  return Math.min(620, Math.max(320, Math.round(extent * 1.3)));
}
