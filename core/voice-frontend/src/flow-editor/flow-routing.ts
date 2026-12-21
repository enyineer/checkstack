import {
  ESTIMATED_HEADER_HEIGHT,
  ESTIMATED_ROW_HEIGHT,
  NODE_CARD_WIDTH,
  NODE_INPUT_OFFSET,
  outputPortsOf,
  type FlowGraph,
  type FlowNodeCatalog,
} from "@checkstack/voice-common";
import {
  isBackEdge,
  routeEdges,
  type Point,
  type RoutingEdge,
  type RoutingRect,
} from "./edge-routing";

/** Where one node card is on the canvas and where its ports are, relative to its top left corner. */
export interface NodeGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Height of the input port below the top of the card. */
  inputY: number;
  /** Height of each output port below the top of the card, by port id. */
  portY: Readonly<Record<string, number>>;
}

/** The id of the canvas edge for an output: one edge per output. */
export const edgeIdOf = ({
  nodeId,
  port,
}: {
  nodeId: string;
  port: string;
}): string => `${nodeId}#${port}`;

/** A routed edge: its corner points and whether it doubles back (a loop or repeat). */
export interface FlowEdgeRoute {
  points: Point[];
  loopBack: boolean;
}

/**
 * The card geometry the layout assumes, for a graph whose cards have not been
 * measured (tests, the first paint). The canvas replaces it with the measured
 * geometry as soon as React Flow reports it.
 */
export function estimateGeometry({
  graph,
  catalog,
}: {
  graph: FlowGraph;
  catalog: FlowNodeCatalog;
}): Map<string, NodeGeometry> {
  return new Map(
    graph.nodes.map((node) => {
      const ports = outputPortsOf({ node, catalog });
      const portY = Object.fromEntries(
        ports.map((port, index) => [
          port.port,
          ESTIMATED_HEADER_HEIGHT +
            index * ESTIMATED_ROW_HEIGHT +
            ESTIMATED_ROW_HEIGHT / 2,
        ]),
      );
      return [
        node.id,
        {
          x: node.position?.x ?? 0,
          y: node.position?.y ?? 0,
          width: NODE_CARD_WIDTH,
          height: ESTIMATED_HEADER_HEIGHT + ports.length * ESTIMATED_ROW_HEIGHT,
          inputY: NODE_INPUT_OFFSET,
          portY,
        },
      ] as const;
    }),
  );
}

/**
 * Route every connection of the graph around the cards. Each edge leaves the
 * right side of its output row and enters the input at the top of the target
 * card; nothing crosses a card and no two edges share a lane.
 */
export function routeFlowEdges({
  graph,
  geometry,
}: {
  graph: FlowGraph;
  geometry: ReadonlyMap<string, NodeGeometry>;
}): Map<string, FlowEdgeRoute> {
  const rects: RoutingRect[] = [...geometry.entries()].map(([id, box]) => ({
    id,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
  }));
  const edges: RoutingEdge[] = graph.edges.flatMap((edge) => {
    // A loop to the same step is not drawn (the output row says so).
    if (edge.from.nodeId === edge.to) return [];
    const source = geometry.get(edge.from.nodeId);
    const target = geometry.get(edge.to);
    const rowY = source?.portY[edge.from.port];
    if (!source || !target || rowY === undefined) return [];
    return [
      {
        id: edgeIdOf({ nodeId: edge.from.nodeId, port: edge.from.port }),
        sourceId: edge.from.nodeId,
        targetId: edge.to,
        from: { x: source.x + source.width, y: source.y + rowY },
        to: { x: target.x, y: target.y + target.inputY },
      },
    ];
  });
  const routes = routeEdges({ rects, edges });
  return new Map(
    edges.map((edge) => [
      edge.id,
      {
        points: routes.get(edge.id) ?? [edge.from, edge.to],
        loopBack: isBackEdge({ from: edge.from, to: edge.to }),
      },
    ]),
  );
}

/** One card as React Flow measured it (positions are on the canvas, port heights relative to the card). */
export interface MeasuredNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  inputY: number;
  ports: Record<string, number>;
}

/**
 * The geometry to route with: measured cards where React Flow has measured
 * them, the layout's estimate for the rest (the first paint).
 */
export function mergeGeometry({
  graph,
  catalog,
  measured,
}: {
  graph: FlowGraph;
  catalog: FlowNodeCatalog;
  measured: readonly MeasuredNode[];
}): Map<string, NodeGeometry> {
  const geometry = estimateGeometry({ graph, catalog });
  for (const node of measured) {
    if (!geometry.has(node.id) || node.width <= 0 || node.height <= 0) continue;
    const estimate = geometry.get(node.id)!;
    geometry.set(node.id, {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
      inputY: node.inputY,
      // A port the card has not reported yet keeps its estimate.
      portY: { ...estimate.portY, ...node.ports },
    });
  }
  return geometry;
}
