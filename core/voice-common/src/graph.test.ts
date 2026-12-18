import { describe, expect, it } from "bun:test";
import type { FlowGraph } from "./call-flow";
import { defaultCallFlowGraph } from "./default-flow";
import {
  addNode,
  autoLayout,
  connect,
  destinationOf,
  disconnect,
  endAt,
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
import { nodeTitle, paletteItemsOf } from "./flow-node-type";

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
    expect(decline).toMatchObject({ id: "decline-2", action: "decline" });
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
      "voice.action#decline",
      "voice.hangup",
    ]);
  });

  it("connect replaces the edge of an output and clears its end mark", () => {
    const start = endAt({ graph: flow(), nodeId: "acknowledge", port: "done" });
    expect(
      destinationOf({ graph: start, nodeId: "acknowledge", port: "done" }),
    ).toBe("end");
    const say = newFlowNode({
      type: VOICE_NODE_TYPES.say,
      graph: start,
      catalog,
    });
    const connected = connect({
      graph: addNode({ graph: start, node: say }),
      nodeId: "acknowledge",
      port: "done",
      to: say.id,
    });
    expect(
      destinationOf({ graph: connected, nodeId: "acknowledge", port: "done" }),
    ).toBe(say.id);
    const again = connect({
      graph: connected,
      nodeId: "alert",
      port: "9",
      to: "decline",
    });
    expect(
      again.edges.filter(
        (edge) => edge.from.nodeId === "alert" && edge.from.port === "9",
      ),
    ).toHaveLength(1);
    expect(destinationOf({ graph: again, nodeId: "alert", port: "9" })).toBe(
      "decline",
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
    expect(graph.edges).toEqual([]);
    expect(graph.entryNodeId).toBe("acknowledge");
    const keepsEntry = removeNode({ graph: flow(), id: "decline" });
    expect(keepsEntry.entryNodeId).toBe("alert");
    expect(keepsEntry.edges.some((edge) => edge.to === "decline")).toBe(false);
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
      "decline",
      loose.id,
    ]);
  });

  it("lays out in columns by depth and keeps existing positions", () => {
    const laid = autoLayout({ graph: flow(), catalog });
    const x = (id: string) =>
      laid.nodes.find((node) => node.id === id)!.position!.x;
    expect(x("alert")).toBe(0);
    expect(x("acknowledge")).toBeGreaterThan(x("alert"));
    expect(x("decline")).toBe(x("acknowledge"));
    expect(
      laid.nodes.find((n) => n.id === "decline")!.position!.y,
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
        n.id === "decline" ? { ...n, position: undefined } : n,
      ),
    };
    const fixed = ensurePositions({ graph: partial, catalog });
    expect(fixed.nodes.find((n) => n.id === "alert")!.position).toEqual({
      x: 5,
      y: 6,
    });
    expect(fixed.nodes.find((n) => n.id === "decline")!.position).toBeDefined();
  });

  it("places a hand-added node one column right of the chosen node, off any other node", () => {
    const laid = autoLayout({ graph: flow(), catalog });
    const at = (id: string) =>
      laid.nodes.find((node) => node.id === id)!.position!;
    const spot = freePosition({ graph: laid, near: "alert" });
    expect(spot.x).toBe(at("alert").x + 340);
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
