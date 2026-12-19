import { describe, expect, it } from "bun:test";
import type { FlowGraph } from "./call-flow";
import { defaultCallFlowGraph } from "./default-flow";
import {
  ESTIMATED_HEADER_HEIGHT,
  ESTIMATED_ROW_HEIGHT,
  NODE_CARD_WIDTH,
  addNode,
  autoLayout,
  COLUMN_WIDTH,
  connect,
  destinationOf,
  disconnect,
  ensurePositions,
  freePosition,
  newFlowNode,
  outlineOrder,
  removeNode,
  renameNodeId,
  replaceNode,
  uniqueNodeId,
} from "./graph";
import { builtInCatalog, validateBuiltIn } from "./test-fixtures";
import { VOICE_NODE_TYPES, builtInFlowNodeTypeInfos } from "./voice-nodes";
import { nodeTitle, outputPortsOf, paletteItemsOf } from "./flow-node-type";

const catalog = builtInCatalog();
const flow = (): FlowGraph => defaultCallFlowGraph();

describe("graph edits", () => {
  it("makes unique node ids", () => {
    expect(uniqueNodeId({ graph: flow(), base: "alert" })).toBe("alert-2");
    expect(uniqueNodeId({ graph: flow(), base: "fresh" })).toBe("fresh");
  });

  it("builds a node of every type from the type's defaults", () => {
    for (const { id } of builtInFlowNodeTypeInfos()) {
      const node = newFlowNode({ type: id, graph: flow(), catalog });
      expect(node.type).toBe(id);
    }
  });

  it("builds a node of a variant and names it after the variant", () => {
    const decline = newFlowNode({
      type: VOICE_NODE_TYPES.action,
      variantKey: "decline",
      graph: flow(),
      catalog,
    });
    expect(decline).toMatchObject({ id: "decline", action: "decline" });
    expect(nodeTitle({ node: decline, catalog })).toBe("Decline");
    expect(
      nodeTitle({
        node: { ...decline, confirm: { en: "Another text." } },
        catalog,
      }),
    ).toBe("Decline");
    expect(nodeTitle({ node: { id: "x", type: "gone.node" }, catalog })).toBe(
      "gone.node",
    );
  });

  it("offers one palette item per type, and one per variant of a type that has variants", () => {
    expect(paletteItemsOf({ catalog }).map((item) => item.key)).toEqual([
      "voice.say",
      "voice.keypress",
      "voice.listen",
      "voice.pause",
      "voice.action#acknowledge",
      "voice.action#escalate",
      "voice.action#decline",
      "voice.hangup",
    ]);
  });

  it("connect replaces the edge of an output", () => {
    const start = flow();
    expect(
      destinationOf({ graph: start, nodeId: "alert", port: "no-answer" }),
    ).toBe("hangup");
    const say = newFlowNode({
      type: VOICE_NODE_TYPES.say,
      graph: start,
      catalog,
    });
    const connected = connect({
      graph: addNode({ graph: start, node: say }),
      nodeId: "alert",
      port: "no-answer",
      to: say.id,
    });
    expect(
      destinationOf({ graph: connected, nodeId: "alert", port: "no-answer" }),
    ).toBe(say.id);
    const again = connect({
      graph: connected,
      nodeId: "alert",
      port: "9",
      to: "escalate",
    });
    expect(
      again.edges.filter(
        (edge) => edge.from.nodeId === "alert" && edge.from.port === "9",
      ),
    ).toHaveLength(1);
    expect(destinationOf({ graph: again, nodeId: "alert", port: "9" })).toBe(
      "escalate",
    );
  });

  it("disconnect leaves the output unconnected", () => {
    const graph = disconnect({ graph: flow(), nodeId: "alert", port: "1" });
    expect(
      destinationOf({ graph, nodeId: "alert", port: "1" }),
    ).toBeUndefined();
    expect(validateBuiltIn({ graph }).errors.map((e) => e.code)).toContain(
      "unconnected-output",
    );
  });

  it("removeNode drops its connections and moves the entry", () => {
    const graph = removeNode({ graph: flow(), id: "alert" });
    // The outcome cards have no outputs, so nothing is left to lead anywhere.
    expect(graph.edges).toEqual([]);
    expect(graph.entryNodeId).toBe("acknowledge");
    const keepsEntry = removeNode({ graph: flow(), id: "escalate" });
    expect(keepsEntry.entryNodeId).toBe("alert");
    expect(keepsEntry.edges.some((edge) => edge.to === "escalate")).toBe(false);
  });

  it("replaceNode prunes connections on outputs the node lost", () => {
    const base = flow();
    const alert = base.nodes[0]!;
    const graph = replaceNode({
      graph: base,
      node: { ...alert, keys: ["1", "2"] },
      catalog,
    });
    expect(
      destinationOf({ graph, nodeId: "alert", port: "9" }),
    ).toBeUndefined();
    expect(destinationOf({ graph, nodeId: "alert", port: "1" })).toBe(
      "acknowledge",
    );
  });

  it("renames a node id everywhere", () => {
    const graph = renameNodeId({ graph: flow(), from: "alert", to: "page" });
    expect(graph.entryNodeId).toBe("page");
    expect(
      graph.edges.every(
        (edge) => edge.from.nodeId !== "alert" && edge.to !== "alert",
      ),
    ).toBe(true);
    expect(validateBuiltIn({ graph }).valid).toBe(true);
  });

  it("orders the outline from the entry, breadth first, unreached last", () => {
    const loose = newFlowNode({
      type: VOICE_NODE_TYPES.pause,
      graph: flow(),
      catalog,
    });
    const graph = addNode({ graph: flow(), node: loose });
    expect(outlineOrder({ graph, catalog })).toEqual([
      "alert",
      "acknowledge",
      "escalate",
      "hangup",
      loose.id,
    ]);
  });

  it("lays out in columns by depth and keeps existing positions", () => {
    const laid = autoLayout({ graph: flow(), catalog });
    const x = (id: string) =>
      laid.nodes.find((node) => node.id === id)!.position!.x;
    expect(x("alert")).toBe(0);
    expect(x("acknowledge")).toBeGreaterThan(x("alert"));
    expect(x("escalate")).toBe(x("acknowledge"));
    expect(
      laid.nodes.find((n) => n.id === "escalate")!.position!.y,
    ).toBeGreaterThan(
      laid.nodes.find((n) => n.id === "acknowledge")!.position!.y,
    );
    const moved = {
      ...laid,
      nodes: laid.nodes.map((n) =>
        n.id === "alert" ? { ...n, position: { x: 5, y: 6 } } : n,
      ),
    };
    expect(ensurePositions({ graph: moved, catalog })).toBe(moved);
    const partial = {
      ...moved,
      nodes: moved.nodes.map((n) =>
        n.id === "escalate" ? { ...n, position: undefined } : n,
      ),
    };
    const fixed = ensurePositions({ graph: partial, catalog });
    expect(fixed.nodes.find((n) => n.id === "alert")!.position).toEqual({
      x: 5,
      y: 6,
    });
    expect(fixed.nodes.find((n) => n.id === "escalate")!.position).toBeDefined();
  });

  it("places a hand-added node one column right of the chosen node, off any other node", () => {
    const laid = autoLayout({ graph: flow(), catalog });
    const at = (id: string) =>
      laid.nodes.find((node) => node.id === id)!.position!;
    const spot = freePosition({ graph: laid, near: "alert" });
    expect(spot.x).toBe(at("alert").x + COLUMN_WIDTH);
    // acknowledge already sits one column right of alert at y 0: the new node moves down past it.
    expect(spot.y).toBeGreaterThan(at("acknowledge").y);
    const clear = freePosition({ graph: laid });
    expect(
      laid.nodes.every(
        (node) =>
          node.position!.x !== clear.x ||
          Math.abs(node.position!.y - clear.y) >= 160,
      ),
    ).toBe(true);
  });
});

/** The flagship flow: say, ask for a key (five outputs), three outcomes, hang up, with a repeat and an ask-again loop. */
const askFlow = (): FlowGraph => ({
  entryNodeId: "summary",
  nodes: [
    { id: "bye", type: VOICE_NODE_TYPES.hangup, text: { en: "Goodbye." } },
    {
      id: "unanswered",
      type: VOICE_NODE_TYPES.say,
      source: "fixed",
      text: { en: "We could not reach you." },
    },
    {
      id: "handover",
      type: VOICE_NODE_TYPES.say,
      source: "fixed",
      text: { en: "Handing over." },
    },
    {
      id: "acknowledge",
      type: VOICE_NODE_TYPES.action,
      action: "acknowledge",
      confirm: { en: "Acknowledged." },
    },
    {
      id: "ask",
      type: VOICE_NODE_TYPES.keypress,
      prompt: { en: "Press 1 or 2." },
      keys: ["1", "2", "9"],
      timeoutSeconds: 8,
      maxRetries: 2,
    },
    {
      id: "summary",
      type: VOICE_NODE_TYPES.say,
      source: "fixed",
      text: { en: "Alert." },
    },
  ],
  edges: [
    { from: { nodeId: "summary", port: "next" }, to: "ask" },
    { from: { nodeId: "ask", port: "1" }, to: "acknowledge" },
    { from: { nodeId: "ask", port: "2" }, to: "handover" },
    { from: { nodeId: "ask", port: "9" }, to: "summary" },
    { from: { nodeId: "ask", port: "no-answer" }, to: "unanswered" },
    { from: { nodeId: "ask", port: "invalid" }, to: "ask" },
    { from: { nodeId: "unanswered", port: "next" }, to: "bye" },
    { from: { nodeId: "handover", port: "next" }, to: "bye" },
  ],
});

describe("autoLayout (tidy up)", () => {
  const laid = () => autoLayout({ graph: askFlow(), catalog });
  const at = (graph: FlowGraph, id: string) =>
    graph.nodes.find((node) => node.id === id)!.position!;
  const heightOf = (graph: FlowGraph, id: string) => {
    const node = graph.nodes.find((candidate) => candidate.id === id)!;
    return (
      ESTIMATED_HEADER_HEIGHT +
      outputPortsOf({ node, catalog }).length * ESTIMATED_ROW_HEIGHT
    );
  };

  it("puts every node in a layer to the right of what leads to it, loops excepted", () => {
    const graph = laid();
    const forward = graph.edges.filter(
      (edge) =>
        !(
          edge.from.nodeId === "ask" &&
          ["9", "invalid"].includes(edge.from.port)
        ),
    );
    for (const edge of forward) {
      expect(at(graph, edge.to).x).toBeGreaterThan(
        at(graph, edge.from.nodeId).x,
      );
    }
    expect(at(graph, "summary").x).toBe(0);
    // The loops (repeat, ask again) leave the layering alone.
    expect(at(graph, "ask").x).toBe(COLUMN_WIDTH);
    expect(at(graph, "bye").x).toBe(3 * COLUMN_WIDTH);
  });

  it("never overlaps two nodes and leaves room for edge lanes between stacked cards", () => {
    const graph = laid();
    for (const a of graph.nodes) {
      for (const b of graph.nodes) {
        if (a.id >= b.id) continue;
        const pa = a.position!;
        const pb = b.position!;
        const separatedX =
          pa.x + NODE_CARD_WIDTH <= pb.x || pb.x + NODE_CARD_WIDTH <= pa.x;
        const separatedY =
          pa.y + heightOf(graph, a.id) + 60 <= pb.y ||
          pb.y + heightOf(graph, b.id) + 60 <= pa.y;
        expect(separatedX || separatedY).toBe(true);
      }
    }
  });

  it("stacks the children of a node in the order of its output rows", () => {
    const graph = laid();
    // Press 1, Press 2, then No answer: acknowledge, handover, unanswered from top to bottom.
    expect(at(graph, "acknowledge").y).toBeLessThan(at(graph, "handover").y);
    expect(at(graph, "handover").y).toBeLessThan(at(graph, "unanswered").y);
  });

  it("is deterministic, whatever order the nodes are listed in", () => {
    expect(laid()).toEqual(laid());
    const shuffled = askFlow();
    shuffled.nodes.reverse();
    const again = autoLayout({ graph: shuffled, catalog });
    for (const node of laid().nodes)
      expect(at(again, node.id)).toEqual(node.position!);
  });

  it("uses measured heights when given, so tall cards push their neighbours down", () => {
    const base = laid();
    const tall = autoLayout({
      graph: askFlow(),
      catalog,
      heights: { acknowledge: 400 },
    });
    expect(at(tall, "handover").y - at(tall, "acknowledge").y).toBeGreaterThan(
      at(base, "handover").y - at(base, "acknowledge").y,
    );
  });

  it("lays out nodes that nothing leads to, and loops that never reach the entry", () => {
    const graph = askFlow();
    const loose = newFlowNode({ type: VOICE_NODE_TYPES.pause, graph, catalog });
    const result = autoLayout({
      graph: addNode({ graph, node: loose }),
      catalog,
    });
    expect(at(result, loose.id)).toBeDefined();
    expect(
      autoLayout({ graph: { entryNodeId: "", nodes: [], edges: [] }, catalog })
        .nodes,
    ).toEqual([]);
  });
});
