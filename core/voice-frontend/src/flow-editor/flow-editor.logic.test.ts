import { describe, expect, it } from "bun:test";
import {
  autoLayout,
  defaultCallFlowGraph,
  validateCallFlow,
  paletteItemsOf,
  VOICE_NODE_TYPES,
  type FlowGraph,
} from "@checkstack/voice-common";
import { testNodeTypes } from "./test-support";
import {
  applyDestination,
  canvasHeightOf,
  currentChoice,
  decodeChoice,
  edgeLabelOf,
  encodeChoice,
  issuesByNode,
  moveNode,
  nodeLabelOf,
  nodeOptions,
  outputRows,
  pendingMessage,
  tapHangup,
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
    const result = tapNode({ graph: flow(), pending, nodeId: "escalate" });
    expect(result.connected).toBe(true);
    expect(result.pending).toBeUndefined();
    expect(
      currentChoice({ graph: result.graph, nodeId: "alert", port: "9" }),
    ).toEqual({ kind: "node", id: "escalate" });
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
    expect(tapNode({ graph, pending: undefined, nodeId: "escalate" })).toEqual({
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

  it("adds a Hang up node at the selected output and connects it", () => {
    const result = tapHangup({
      graph: flow(),
      pending: { nodeId: "alert", port: "9" },
      nodeTypes,
    });
    expect(result.createdId).toBeDefined();
    const created = result.graph.nodes.find((n) => n.id === result.createdId);
    expect(created?.type).toBe("voice.hangup");
    expect(
      currentChoice({ graph: result.graph, nodeId: "alert", port: "9" }),
    ).toEqual({ kind: "node", id: result.createdId! });
    expect(result.pending).toBeUndefined();
    expect(validateCallFlow({ graph: result.graph, catalog }).valid).toBe(true);
  });

  it("announces what to do next", () => {
    expect(
      pendingMessage({
        graph: flow(),
        pending: { nodeId: "alert", port: "1" },
        locale: "en",
        nodeTypes,
      }),
    ).toContain('"Press 1" of Ask for a key');
  });
});

describe("destination choices", () => {
  it("round-trip through the picker value", () => {
    const choices: DestinationChoice[] = [
      { kind: "node", id: "a:b" },
      { kind: "hangup" },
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
      choice: { kind: "node", id: "escalate" },
      nodeTypes,
    }).graph;
    expect(currentChoice({ graph, nodeId: "alert", port: "9" })).toEqual({
      kind: "node",
      id: "escalate",
    });
    graph = applyDestination({
      graph,
      nodeId: "alert",
      port: "9",
      choice: { kind: "hangup" },
      nodeTypes,
    }).graph;
    // Several outputs may share one Hang up node: connect another output to the one just added.
    const hangupId = graph.nodes.at(-1)!.id;
    expect(currentChoice({ graph, nodeId: "alert", port: "9" })).toEqual({
      kind: "node",
      id: hangupId,
    });
    expect(graph.nodes.at(-1)?.type).toBe("voice.hangup");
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
      "escalate",
      "hangup",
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
      locale: "en",
      nodeTypes,
    });
    expect(rows.map((r) => [r.port, r.destinationLabel])).toEqual([
      ["1", "Acknowledge"],
      ["2", "Escalate"],
      ["9", "Not connected"],
      ["no-answer", "Hang up"],
      ["invalid", "Repeats this step"],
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
      ["escalate", false],
      ["hangup", false],
    ]);
    const edges = toCanvasEdges({ graph, selectedId: undefined });
    // The two loops back to the question itself are not drawn.
    expect(edges).toHaveLength(3);
    expect(edges.find((e) => e.id === "alert#1")).toMatchObject({
      source: "alert",
      sourceHandle: "1",
      target: "acknowledge",
    });
  });

  it("marks the edges of the selected node as related, and draws every edge as a routed edge", () => {
    const graph = flow();
    const all = toCanvasEdges({ graph, selectedId: "alert" });
    expect(all.every((e) => e.type === "routed")).toBe(true);
    expect(all.filter((e) => e.data.related)).toHaveLength(3);
    expect(
      toCanvasEdges({ graph, selectedId: "escalate" }).filter(
        (e) => e.data.related,
      ),
    ).toHaveLength(1);
    expect(
      toCanvasEdges({ graph, selectedId: undefined }).some(
        (e) => e.data.related,
      ),
    ).toBe(false);
  });

  it("moving a node rewrites only that node, and only when it changed", () => {
    const graph = flow();
    const moved = moveNode({ graph, id: "escalate", position: { x: 1, y: 2 } });
    expect(moved.nodes.find((n) => n.id === "escalate")?.position).toEqual({
      x: 1,
      y: 2,
    });
    expect(moved.nodes[0]).toBe(graph.nodes[0]!);
    expect(
      moveNode({ graph: moved, id: "escalate", position: { x: 1, y: 2 } }),
    ).toEqual(moved);
  });
});

describe("nodeLabelOf", () => {
  const locale = "en";
  const labelOf = ({ graph, id }: { graph: FlowGraph; id: string }) =>
    nodeLabelOf({ graph, id, locale, nodeTypes });
  const say = ({
    id,
    text,
  }: {
    id: string;
    text?: string;
  }): FlowGraph["nodes"][number] => ({
    id,
    type: VOICE_NODE_TYPES.say,
    source: "fixed",
    text: text === undefined ? {} : { en: text },
  });
  const graphOf = ({ nodes }: { nodes: FlowGraph["nodes"] }): FlowGraph => ({
    entryNodeId: nodes[0]!.id,
    nodes,
    edges: [],
  });

  it("uses the title of a card whose title is unique", () => {
    const graph = flow();
    expect(labelOf({ graph, id: "alert" })).toBe("Ask for a key");
    expect(labelOf({ graph, id: "acknowledge" })).toBe("Acknowledge");
    expect(labelOf({ graph, id: "hangup" })).toBe("Hang up");
  });

  it("tells two say cards apart by what they say, never by a number", () => {
    const graph = graphOf({
      nodes: [
        say({ id: "summary", text: "Summary of the incident" }),
        say({ id: "unanswered", text: "We could not reach you." }),
      ],
    });
    expect(labelOf({ graph, id: "unanswered" })).toBe(
      'Say "We could not reach you."',
    );
    expect(labelOf({ graph, id: "summary" })).toBe(
      'Say "Summary of the incident"',
    );
  });

  it("cuts a long text to about 30 characters with an ellipsis", () => {
    const graph = graphOf({
      nodes: [
        say({
          id: "a",
          text: "Please stay on the line while we connect your call to the engineer",
        }),
        say({ id: "b", text: "Short" }),
      ],
    });
    expect(labelOf({ graph, id: "a" })).toBe(
      'Say "Please stay on the line while…"',
    );
    expect(labelOf({ graph, id: "b" })).toBe('Say "Short"');
  });

  it("falls back to a number when a card has no text and shares its title", () => {
    const graph = graphOf({ nodes: [say({ id: "a" }), say({ id: "b" })] });
    expect(labelOf({ graph, id: "a" })).toBe("Say 1");
    expect(labelOf({ graph, id: "b" })).toBe("Say 2");
  });

  it("numbers duplicates that say the same text and never shows an id", () => {
    const graph = graphOf({
      nodes: [
        say({ id: "n-1", text: "Hello" }),
        say({ id: "n-2", text: "Hello" }),
        say({ id: "n-3", text: "Goodbye" }),
      ],
    });
    expect(labelOf({ graph, id: "n-1" })).toBe('Say "Hello" 1');
    expect(labelOf({ graph, id: "n-2" })).toBe('Say "Hello" 2');
    expect(labelOf({ graph, id: "n-3" })).toBe('Say "Goodbye"');
    for (const id of ["n-1", "n-2", "n-3"]) {
      expect(labelOf({ graph, id })).not.toContain(id);
    }
  });

  it("reads the same in the output rows, the edge label and the destination picker", () => {
    const graph: FlowGraph = {
      entryNodeId: "alert",
      nodes: [
        ...flow().nodes.filter((node) => node.id !== "hangup"),
        say({ id: "unanswered", text: "We could not reach you." }),
        say({ id: "summary", text: "Summary" }),
      ],
      edges: [
        { from: { nodeId: "alert", port: "no-answer" }, to: "unanswered" },
      ],
    };
    const target = 'Say "We could not reach you."';
    const rows = outputRows({
      graph,
      node: graph.nodes.find((node) => node.id === "alert")!,
      issues: [],
      locale,
      nodeTypes,
    });
    expect(rows.find((row) => row.port === "no-answer")?.destinationLabel).toBe(
      target,
    );
    expect(
      edgeLabelOf({
        graph,
        source: "alert",
        port: "no-answer",
        target: "unanswered",
        locale,
        nodeTypes,
      }),
    ).toContain(target);
    expect(
      nodeOptions({ graph, locale, nodeTypes }).find(
        (option) => option.id === "unanswered",
      )?.label,
    ).toStartWith(target);
  });
});

describe("canvasHeightOf", () => {
  it("fits a small flow instead of leaving an empty band", () => {
    const height = canvasHeightOf({ graph: defaultCallFlowGraph() });
    expect(height).toBeGreaterThanOrEqual(320);
    expect(height).toBeLessThanOrEqual(620);
  });
  it("is capped at the default height", () => {
    const graph = defaultCallFlowGraph();
    const tall = {
      ...graph,
      nodes: graph.nodes.map((node, index) => ({
        ...node,
        position: { x: 0, y: index * 2000 },
      })),
    };
    expect(canvasHeightOf({ graph: tall })).toBe(620);
  });
});
