import { describe, expect, it } from "bun:test";
import {
  VOICE_NODE_TYPES,
  autoLayout,
  replaceNode,
  type FlowGraph,
} from "@checkstack/voice-common";
import {
  isBackEdge,
  roundedPath,
  routeEdges,
  simplifyPolyline,
  trimEnd,
  type Point,
  type RoutingEdge,
  type RoutingRect,
} from "./edge-routing";
import {
  edgeIdOf,
  estimateGeometry,
  mergeGeometry,
  routeFlowEdges,
  type FlowEdgeRoute,
} from "./flow-routing";
import { testNodeTypes } from "./test-support";

type Segment = { a: Point; b: Point };

const segmentsOf = ({ points }: { points: Point[] }): Segment[] =>
  points.slice(1).map((b, index) => ({ a: points[index]!, b }));

const horizontal = (segment: Segment) => segment.a.y === segment.b.y;

/** True when the segment passes through the inside of the rectangle (touching its border is fine). */
function crossesInside({
  segment,
  rect,
}: {
  segment: Segment;
  rect: RoutingRect;
}): boolean {
  const left = rect.x;
  const right = rect.x + rect.width;
  const top = rect.y;
  const bottom = rect.y + rect.height;
  const x0 = Math.min(segment.a.x, segment.b.x);
  const x1 = Math.max(segment.a.x, segment.b.x);
  const y0 = Math.min(segment.a.y, segment.b.y);
  const y1 = Math.max(segment.a.y, segment.b.y);
  return x0 < right && x1 > left && y0 < bottom && y1 > top;
}

/** The overlapping length of two collinear segments (0 when they only cross or touch). */
function sharedLength({ a, b }: { a: Segment; b: Segment }): number {
  if (horizontal(a) && horizontal(b) && a.a.y === b.a.y) {
    const lo = Math.max(Math.min(a.a.x, a.b.x), Math.min(b.a.x, b.b.x));
    const hi = Math.min(Math.max(a.a.x, a.b.x), Math.max(b.a.x, b.b.x));
    return Math.max(0, hi - lo);
  }
  if (!horizontal(a) && !horizontal(b) && a.a.x === b.a.x) {
    const lo = Math.max(Math.min(a.a.y, a.b.y), Math.min(b.a.y, b.b.y));
    const hi = Math.min(Math.max(a.a.y, a.b.y), Math.max(b.a.y, b.b.y));
    return Math.max(0, hi - lo);
  }
  return 0;
}

const MARGIN = 18;

/** Assert the router's promises for a set of routed edges. */
function expectCleanRoutes({
  rects,
  edges,
  routes,
}: {
  rects: RoutingRect[];
  edges: RoutingEdge[];
  routes: Map<string, Point[]>;
}): void {
  expect(routes.size).toBe(edges.length);
  for (const edge of edges) {
    const points = routes.get(edge.id)!;
    expect(points[0]).toEqual(edge.from);
    expect(points.at(-1)).toEqual(edge.to);
    for (const segment of segmentsOf({ points })) {
      // Only horizontal and vertical lines.
      expect(segment.a.x === segment.b.x || segment.a.y === segment.b.y).toBe(
        true,
      );
      for (const rect of rects) {
        expect(crossesInside({ segment, rect })).toBe(false);
      }
    }
  }
  // No two edges share a lane, except on the stubs into the same port.
  for (const [indexA, edgeA] of edges.entries()) {
    for (const edgeB of edges.slice(indexA + 1)) {
      const mergesAtPort =
        edgeA.targetId === edgeB.targetId && edgeA.to.y === edgeB.to.y;
      const stubs = (edge: RoutingEdge) => (point: Point) =>
        (point.x === edge.to.x - MARGIN && point.y === edge.to.y) ||
        point.x === edge.to.x;
      for (const a of segmentsOf({ points: routes.get(edgeA.id)! })) {
        for (const b of segmentsOf({ points: routes.get(edgeB.id)! })) {
          const touchesPort =
            mergesAtPort &&
            (stubs(edgeA)(a.a) || stubs(edgeA)(a.b)) &&
            (stubs(edgeB)(b.a) || stubs(edgeB)(b.b)) &&
            a.a.y === a.b.y &&
            b.a.y === b.b.y;
          if (touchesPort) continue;
          expect(sharedLength({ a, b })).toBe(0);
        }
      }
    }
  }
}

describe("routeEdges", () => {
  const rect = (id: string, x: number, y: number): RoutingRect => ({
    id,
    x,
    y,
    width: 200,
    height: 100,
  });
  const edge = ({
    id,
    from,
    to,
    sourceY = 30,
    targetY = 20,
    rects,
  }: {
    id: string;
    from: string;
    to: string;
    sourceY?: number;
    targetY?: number;
    rects: RoutingRect[];
  }): RoutingEdge => {
    const source = rects.find((r) => r.id === from)!;
    const target = rects.find((r) => r.id === to)!;
    return {
      id,
      sourceId: from,
      targetId: to,
      from: { x: source.x + source.width, y: source.y + sourceY },
      to: { x: target.x, y: target.y + targetY },
    };
  };

  it("routes a forward edge straight when nothing is in the way", () => {
    const rects = [rect("a", 0, 0), rect("b", 400, 10)];
    const edges = [edge({ id: "e", from: "a", to: "b", rects })];
    const routes = routeEdges({ rects, edges });
    expectCleanRoutes({ rects, edges, routes });
    expect(routes.get("e")!.length).toBeLessThanOrEqual(4);
  });

  it("goes around a card that stands in the way", () => {
    const rects = [rect("a", 0, 0), rect("wall", 300, -40), rect("b", 700, 0)];
    const edges = [
      edge({ id: "e", from: "a", to: "b", sourceY: 50, targetY: 50, rects }),
    ];
    const routes = routeEdges({ rects, edges });
    expectCleanRoutes({ rects, edges, routes });
  });

  it("sends a back-edge around the outside, never through the gap between cards", () => {
    const rects = [rect("a", 0, 100), rect("b", 400, 100)];
    const edges = [edge({ id: "back", from: "b", to: "a", rects })];
    const routes = routeEdges({ rects, edges });
    expectCleanRoutes({ rects, edges, routes });
    const points = routes.get("back")!;
    const top = Math.min(...rects.map((r) => r.y));
    const bottom = Math.max(...rects.map((r) => r.y + r.height));
    // It leaves the band the cards occupy: above the tops or below the bottoms.
    expect(points.some((point) => point.y < top || point.y > bottom)).toBe(
      true,
    );
    expect(isBackEdge({ from: edges[0]!.from, to: edges[0]!.to })).toBe(true);
  });

  it("loops a self-edge around its own card", () => {
    const rects = [rect("a", 100, 100)];
    const edges = [
      edge({ id: "loop", from: "a", to: "a", sourceY: 60, targetY: 20, rects }),
    ];
    const routes = routeEdges({ rects, edges });
    expectCleanRoutes({ rects, edges, routes });
    const points = routes.get("loop")!;
    expect(points.some((p) => p.y < 100 || p.y > 200)).toBe(true);
  });

  it("gives edges converging on one card their own lanes", () => {
    const rects = [
      rect("a", 0, 0),
      rect("b", 0, 200),
      rect("c", 0, 400),
      rect("t", 500, 200),
    ];
    const edges = ["a", "b", "c"].map((from) =>
      edge({ id: `e-${from}`, from, to: "t", rects }),
    );
    const routes = routeEdges({ rects, edges });
    expectCleanRoutes({ rects, edges, routes });
  });

  it("gives edges leaving adjacent rows their own lanes", () => {
    const rects = [rect("a", 0, 0), rect("t1", 450, -60), rect("t2", 450, 160)];
    const edges = [
      edge({ id: "r1", from: "a", to: "t1", sourceY: 30, rects }),
      edge({ id: "r2", from: "a", to: "t2", sourceY: 60, rects }),
      edge({ id: "r3", from: "a", to: "t1", sourceY: 90, rects }),
    ];
    const routes = routeEdges({ rects, edges });
    expectCleanRoutes({ rects, edges, routes });
  });

  it("is deterministic", () => {
    const rects = [rect("a", 0, 0), rect("b", 400, 150), rect("c", 800, 0)];
    const edges = [
      edge({ id: "e1", from: "a", to: "b", rects }),
      edge({ id: "e2", from: "b", to: "c", rects }),
      edge({ id: "e3", from: "c", to: "a", rects }),
    ];
    const first = [...routeEdges({ rects, edges })];
    const second = [...routeEdges({ rects, edges })];
    expect(second).toEqual(first);
  });

  it("returns an empty map for no edges", () => {
    expect(routeEdges({ rects: [], edges: [] }).size).toBe(0);
  });
});

describe("path helpers", () => {
  it("keeps only the corners of a polyline", () => {
    expect(
      simplifyPolyline({
        points: [
          { x: 0, y: 0 },
          { x: 5, y: 0 },
          { x: 5, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
        ],
      }),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
    ]);
  });

  it("rounds each bend and shrinks the radius on short segments", () => {
    const path = roundedPath({
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 4 },
        { x: 200, y: 4 },
      ],
      radius: 10,
    });
    expect(path.startsWith("M 0 0")).toBe(true);
    expect(path).toContain("Q 100 0");
    // The 4px riser cannot hold two 10px radii: each is limited to half of it.
    expect(path).toContain("L 100 2");
  });
});

describe("trimEnd", () => {
  it("shortens the last segment so the arrow stops short of the port", () => {
    expect(
      trimEnd({
        points: [
          { x: 0, y: 0 },
          { x: 0, y: 50 },
          { x: 40, y: 50 },
        ],
        by: 10,
      }),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 50 },
      { x: 30, y: 50 },
    ]);
  });

  it("leaves a stub shorter than the trim alone", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 5, y: 0 },
    ];
    expect(trimEnd({ points, by: 10 })).toEqual(points);
  });
});

/** The demo flow of the screenshots: say, ask for a key, three outcomes, hang up. */
const demoFlow = (): FlowGraph => ({
  entryNodeId: "summary",
  nodes: [
    {
      id: "summary",
      type: VOICE_NODE_TYPES.say,
      source: "assistant",
      text: {},
      instruction: { en: "Summarize the incident." },
      fallback: { en: "Critical alert." },
      maxWords: 40,
      budgetSeconds: 6,
    },
    {
      id: "ask",
      type: VOICE_NODE_TYPES.keypress,
      prompt: { en: "Press 1 to acknowledge. Press 2 to hand over." },
      keys: ["1", "2", "9"],
      timeoutSeconds: 8,
      maxRetries: 2,
    },
    {
      id: "acknowledge",
      type: VOICE_NODE_TYPES.action,
      action: "acknowledge",
      confirm: { en: "Acknowledged." },
    },
    {
      id: "handover",
      type: VOICE_NODE_TYPES.action,
      action: "decline",
      confirm: { en: "Handing this to your backup." },
    },
    {
      id: "unanswered",
      type: VOICE_NODE_TYPES.say,
      source: "fixed",
      text: { en: "We could not reach you." },
    },
    { id: "bye", type: VOICE_NODE_TYPES.hangup, text: { en: "Goodbye." } },
  ],
  edges: [
    { from: { nodeId: "summary", port: "next" }, to: "ask" },
    { from: { nodeId: "ask", port: "1" }, to: "acknowledge" },
    { from: { nodeId: "ask", port: "2" }, to: "handover" },
    { from: { nodeId: "ask", port: "9" }, to: "summary" },
    { from: { nodeId: "ask", port: "no-answer" }, to: "unanswered" },
    { from: { nodeId: "ask", port: "invalid" }, to: "ask" },
    { from: { nodeId: "unanswered", port: "next" }, to: "bye" },
  ],
});

const { catalog } = testNodeTypes();

function demoRouting({ graph }: { graph: FlowGraph }) {
  const geometry = estimateGeometry({ graph, catalog });
  const routes = routeFlowEdges({ graph, geometry });
  const rects: RoutingRect[] = [...geometry.entries()].map(([id, box]) => ({
    id,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
  }));
  // A loop to the same step is not drawn, so it is not routed either.
  const edges: RoutingEdge[] = graph.edges
    .filter((edge) => edge.from.nodeId !== edge.to)
    .map((edge) => {
    const source = geometry.get(edge.from.nodeId)!;
    const target = geometry.get(edge.to)!;
    return {
      id: edgeIdOf({ nodeId: edge.from.nodeId, port: edge.from.port }),
      sourceId: edge.from.nodeId,
      targetId: edge.to,
      from: {
        x: source.x + source.width,
        y: source.y + source.portY[edge.from.port]!,
      },
      to: { x: target.x, y: target.y + target.inputY },
    };
  });
  return {
    rects,
    edges,
    routes: new Map<string, Point[]>(
      [...routes.entries()].map(([id, route]: [string, FlowEdgeRoute]) => [
        id,
        route.points,
      ]),
    ),
    flowRoutes: routes,
  };
}

describe("the demo call flow", () => {
  it("routes every edge around the cards without shared lanes, once tidied", () => {
    const graph = autoLayout({ graph: demoFlow(), catalog });
    const { rects, edges, routes } = demoRouting({ graph });
    expectCleanRoutes({ rects, edges, routes });
  });

  it("routes cleanly from the hand-placed positions of the seeded flow too", () => {
    const positions: Record<string, { x: number; y: number }> = {
      summary: { x: 0, y: 140 },
      ask: { x: 300, y: 90 },
      acknowledge: { x: 640, y: -60 },
      handover: { x: 640, y: 100 },
      unanswered: { x: 640, y: 270 },
      bye: { x: 960, y: 100 },
    };
    const base = demoFlow();
    const graph: FlowGraph = {
      ...base,
      nodes: base.nodes.map((node) => ({
        ...node,
        position: positions[node.id]!,
      })),
    };
    const { rects, edges, routes } = demoRouting({ graph });
    expectCleanRoutes({ rects, edges, routes });
  });

  it("marks the repeat and the ask-again loops as loop-backs and keeps them outside the cards", () => {
    const graph = autoLayout({ graph: demoFlow(), catalog });
    const { flowRoutes, rects } = demoRouting({ graph });
    const repeat = flowRoutes.get(edgeIdOf({ nodeId: "ask", port: "9" }))!;
    expect(flowRoutes.has(edgeIdOf({ nodeId: "ask", port: "invalid" }))).toBe(false);
    const forward = flowRoutes.get(edgeIdOf({ nodeId: "ask", port: "1" }))!;
    expect(repeat.loopBack).toBe(true);
    expect(forward.loopBack).toBe(false);
    const involved = ({ ids }: { ids: string[] }) =>
      rects.filter((r) => ids.includes(r.id));
    for (const { route, ids } of [
      { route: repeat, ids: ["ask", "summary"] },
    ]) {
      // The detour clears the cards it joins: it runs above their tops or below their bottoms.
      const cards = involved({ ids });
      const top = Math.min(...cards.map((r) => r.y));
      const bottom = Math.max(...cards.map((r) => r.y + r.height));
      const ys = route.points.map((point) => point.y);
      expect(Math.min(...ys) < top || Math.max(...ys) > bottom).toBe(true);
    }
  });
});

describe("mergeGeometry", () => {
  it("prefers measured cards and keeps the estimate for the rest", () => {
    const graph = autoLayout({ graph: demoFlow(), catalog });
    const geometry = mergeGeometry({
      graph,
      catalog,
      measured: [
        {
          id: "ask",
          x: 10,
          y: 20,
          width: 260,
          height: 300,
          inputY: 24,
          ports: { "1": 111 },
        },
        {
          id: "unknown",
          x: 0,
          y: 0,
          width: 1,
          height: 1,
          inputY: 0,
          ports: {},
        },
        {
          id: "summary",
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          inputY: 0,
          ports: {},
        },
      ],
    });
    const ask = geometry.get("ask")!;
    expect(ask).toMatchObject({ x: 10, y: 20, height: 300, inputY: 24 });
    expect(ask.portY["1"]).toBe(111);
    // A port the card has not reported keeps its estimate.
    expect(ask.portY["2"]).toBeGreaterThan(0);
    expect(geometry.has("unknown")).toBe(false);
    // An unmeasured card (zero size) is the estimate.
    expect(geometry.get("summary")!.width).toBe(260);
  });
});

describe("keys added and removed on a question", () => {
  const withKeys = ({ graph, keys }: { graph: FlowGraph; keys: string[] }) =>
    replaceNode({
      graph,
      node: { ...graph.nodes.find((node) => node.id === "ask")!, keys },
      catalog,
    });

  it("still routes every line around the cards after a key is added and connected, and after a key with a line is removed", () => {
    const tidy = autoLayout({ graph: demoFlow(), catalog });
    const added = {
      ...withKeys({ graph: tidy, keys: ["1", "2", "3", "9"] }),
    };
    added.edges = [
      ...added.edges,
      { from: { nodeId: "ask", port: "3" }, to: "hangup" },
    ];
    added.nodes = [
      ...added.nodes,
      { id: "hangup", type: VOICE_NODE_TYPES.hangup },
    ];
    const relaid = autoLayout({ graph: added, catalog });
    const first = demoRouting({ graph: relaid });
    expectCleanRoutes(first);
    expect(first.routes.has(edgeIdOf({ nodeId: "ask", port: "3" }))).toBe(true);

    const removed = withKeys({ graph: relaid, keys: ["1", "3", "9"] });
    expect(removed.edges.some((edge) => edge.from.port === "2")).toBe(false);
    const second = demoRouting({
      graph: autoLayout({ graph: removed, catalog }),
    });
    expectCleanRoutes(second);
    expect(second.routes.has(edgeIdOf({ nodeId: "ask", port: "2" }))).toBe(
      false,
    );
  });

  it("gives several outputs that lead to one shared end card separate lanes, merging only at its input", () => {
    const base = demoFlow();
    const graph: FlowGraph = autoLayout({
      graph: {
        ...base,
        edges: [
          { from: { nodeId: "summary", port: "next" }, to: "ask" },
          { from: { nodeId: "ask", port: "1" }, to: "hangup" },
          { from: { nodeId: "ask", port: "2" }, to: "hangup" },
          { from: { nodeId: "ask", port: "9" }, to: "hangup" },
          { from: { nodeId: "ask", port: "no-answer" }, to: "hangup" },
          { from: { nodeId: "ask", port: "invalid" }, to: "hangup" },
        ],
        nodes: base.nodes
          .filter((node) => ["summary", "ask"].includes(node.id))
          .concat([{ id: "hangup", type: VOICE_NODE_TYPES.hangup }]),
      },
      catalog,
    });
    expectCleanRoutes(demoRouting({ graph }));
  });
});
