import { describe, expect, it } from "bun:test";
import {
  autoLayout,
  defaultCallFlowGraph,
  validateCallFlow,
  paletteItemsOf,
  type FlowGraph,
} from "@checkstack/voice-common";
import { testNodeTypes } from "./test-support";
import {
  applyDestination,
  currentChoice,
  decodeChoice,
  encodeChoice,
  issuesByNode,
  moveNode,
  nodeOptions,
  outputRows,
  pendingMessage,
  tapEnd,
  tapNode,
  tapPort,
  toCanvasEdges,
  toCanvasNodes,
  type DestinationChoice,
} from "./flow-editor.logic";

const nodeTypes = testNodeTypes();
const { catalog } = nodeTypes;
const flow = (): FlowGraph =>
  autoLayout({ graph: defaultCallFlowGraph(), catalog });

describe("tap to connect", () => {
  it("selects an output, then connects it to the next node tapped", () => {
    const pending = tapPort({ pending: undefined, nodeId: "alert", port: "9" });
    expect(pending).toEqual({ nodeId: "alert", port: "9" });
    const result = tapNode({ graph: flow(), pending, nodeId: "decline" });
    expect(result.connected).toBe(true);
    expect(result.pending).toBeUndefined();
    expect(
      currentChoice({ graph: result.graph, nodeId: "alert", port: "9" }),
    ).toEqual({ kind: "node", id: "decline" });
  });

  it("tapping the selected output again cancels, tapping another output moves the selection", () => {
    const first = tapPort({ pending: undefined, nodeId: "alert", port: "9" });
    expect(
      tapPort({ pending: first, nodeId: "alert", port: "9" }),
    ).toBeUndefined();
    expect(tapPort({ pending: first, nodeId: "alert", port: "1" })).toEqual({
      nodeId: "alert",
      port: "1",
    });
  });

  it("tapping a node with no output selected changes nothing", () => {
    const graph = flow();
    expect(tapNode({ graph, pending: undefined, nodeId: "decline" })).toEqual({
      graph,
      pending: undefined,
      connected: false,
    });
  });

  it("an output can be connected to its own node (the repeat loop)", () => {
    const result = tapNode({
      graph: flow(),
      pending: { nodeId: "alert", port: "9" },
      nodeId: "alert",
    });
    expect(
      currentChoice({ graph: result.graph, nodeId: "alert", port: "9" }),
    ).toEqual({ kind: "node", id: "alert" });
  });

  it("hangs up at the selected output", () => {
    const result = tapEnd({
      graph: flow(),
      pending: { nodeId: "alert", port: "9" },
    });
    expect(
      currentChoice({ graph: result.graph, nodeId: "alert", port: "9" }),
    ).toEqual({ kind: "end" });
    expect(result.pending).toBeUndefined();
    expect(validateCallFlow({ graph: result.graph, catalog }).valid).toBe(true);
  });

  it("announces what to do next", () => {
    expect(
      pendingMessage({
        graph: flow(),
        pending: { nodeId: "alert", port: "1" },
        nodeTypes,
      }),
    ).toContain('"Press 1" of alert');
  });
});

describe("destination choices", () => {
  it("round-trip through the picker value", () => {
    const choices: DestinationChoice[] = [
      { kind: "node", id: "a:b" },
      { kind: "end" },
      { kind: "none" },
      { kind: "new", item: "voice.action#decline" },
    ];
    for (const choice of choices)
      expect(decodeChoice({ value: encodeChoice({ choice }) })).toEqual(choice);
  });

  it("connects, ends, disconnects and creates a connected node", () => {
    let graph = flow();
    graph = applyDestination({
      graph,
      nodeId: "alert",
      port: "9",
      choice: { kind: "node", id: "decline" },
      nodeTypes,
    }).graph;
    expect(currentChoice({ graph, nodeId: "alert", port: "9" })).toEqual({
      kind: "node",
      id: "decline",
    });
    graph = applyDestination({
      graph,
      nodeId: "alert",
      port: "9",
      choice: { kind: "end" },
      nodeTypes,
    }).graph;
    expect(currentChoice({ graph, nodeId: "alert", port: "9" })).toEqual({
      kind: "end",
    });
    graph = applyDestination({
      graph,
      nodeId: "alert",
      port: "9",
      choice: { kind: "none" },
      nodeTypes,
    }).graph;
    expect(currentChoice({ graph, nodeId: "alert", port: "9" })).toEqual({
      kind: "none",
    });
    const created = applyDestination({
      graph,
      nodeId: "alert",
      port: "9",
      choice: { kind: "new", item: "voice.say" },
      nodeTypes,
    });
    expect(created.createdId).toBeDefined();
    expect(
      currentChoice({ graph: created.graph, nodeId: "alert", port: "9" }),
    ).toEqual({ kind: "node", id: created.createdId! });
    expect(
      created.graph.nodes.find((n) => n.id === created.createdId)?.position,
    ).toBeDefined();
  });

  it("lists the nodes in flow order with their kind", () => {
    const options = nodeOptions({ graph: flow(), locale: "en", nodeTypes });
    expect(options.map((o) => o.id)).toEqual([
      "alert",
      "acknowledge",
      "decline",
    ]);
    expect(options[1]?.label).toContain("Acknowledge");
  });

  it("every palette item makes a node of its type", () => {
    for (const item of paletteItemsOf({ catalog })) {
      const created = applyDestination({
        graph: flow(),
        nodeId: "alert",
        port: "9",
        choice: { kind: "new", item: item.key },
        nodeTypes,
      });
      expect(
        created.graph.nodes.find((n) => n.id === created.createdId)?.type,
      ).toBe(item.type);
    }
  });
});

describe("output rows and issues", () => {
  it("shows where each output goes and pins an issue on its port", () => {
    const graph = applyDestination({
      graph: flow(),
      nodeId: "alert",
      port: "9",
      choice: { kind: "none" },
      nodeTypes,
    }).graph;
    const { errors } = validateCallFlow({ graph, catalog });
    const rows = outputRows({
      graph,
      node: graph.nodes[0]!,
      issues: errors,
      nodeTypes,
    });
    expect(rows.map((r) => [r.port, r.destinationLabel])).toEqual([
      ["1", "acknowledge"],
      ["2", "decline"],
      ["9", "Not connected"],
      ["no-answer", "alert"],
      ["invalid", "alert"],
    ]);
    expect(rows.find((r) => r.port === "9")?.issue?.code).toBe(
      "unconnected-output",
    );
    expect(issuesByNode({ issues: errors }).get("alert")).toHaveLength(1);
  });
});

describe("canvas elements", () => {
  it("derives one node per flow node and one edge per connection, keyed by source output", () => {
    const graph = flow();
    expect(
      toCanvasNodes({ graph, selectedId: "alert" }).map((n) => [
        n.id,
        n.selected,
      ]),
    ).toEqual([
      ["alert", true],
      ["acknowledge", false],
      ["decline", false],
    ]);
    const edges = toCanvasEdges({
      graph,
      selectedId: undefined,
      isLowPower: false,
    });
    expect(edges).toHaveLength(5);
    expect(edges.find((e) => e.id === "alert#1")).toMatchObject({
      source: "alert",
      sourceHandle: "1",
      target: "acknowledge",
    });
  });

  it("animates the edges of the selected node, but never on a low power device", () => {
    const graph = flow();
    expect(
      toCanvasEdges({ graph, selectedId: "alert", isLowPower: false }).every(
        (e) => e.animated,
      ),
    ).toBe(true);
    expect(
      toCanvasEdges({ graph, selectedId: "decline", isLowPower: false }).filter(
        (e) => e.animated,
      ),
    ).toHaveLength(1);
    expect(
      toCanvasEdges({ graph, selectedId: "alert", isLowPower: true }).some(
        (e) => e.animated,
      ),
    ).toBe(false);
  });

  it("moving a node rewrites only that node, and only when it changed", () => {
    const graph = flow();
    const moved = moveNode({ graph, id: "decline", position: { x: 1, y: 2 } });
    expect(moved.nodes.find((n) => n.id === "decline")?.position).toEqual({
      x: 1,
      y: 2,
    });
    expect(moved.nodes[0]).toBe(graph.nodes[0]!);
    expect(
      moveNode({ graph: moved, id: "decline", position: { x: 1, y: 2 } }),
    ).toEqual(moved);
  });
});
