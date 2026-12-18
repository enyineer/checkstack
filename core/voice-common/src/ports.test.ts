import { describe, expect, it } from "bun:test";
import type { FlowNode } from "./call-flow";
import {
  configOf,
  outputPortsOf,
  resolvePorts,
  type FlowNodeTypeInfo,
} from "./flow-node-type";
import { newFlowNode } from "./graph";
import { ack, builtInCatalog, graphOf, validateBuiltIn } from "./test-fixtures";
import {
  VOICE_NODE_PORTS,
  VOICE_NODE_TYPES,
  builtInFlowNodeTypeInfos,
} from "./voice-nodes";

const catalog = builtInCatalog();
const types = builtInFlowNodeTypeInfos();

/**
 * Guard: every node type declares its output ports, and the validator covers
 * each of them. Adding a node type without ports (or a port the validator
 * would not see as unconnected) fails here.
 */
/** A new node with its required texts filled in, so only connections can be wrong. */
function filled({ node }: { node: FlowNode }): FlowNode {
  if (node.type === VOICE_NODE_TYPES.say)
    return { ...node, text: { en: "Hello." } };
  if (
    node.type === VOICE_NODE_TYPES.keypress ||
    node.type === VOICE_NODE_TYPES.listen
  )
    return { ...node, prompt: { en: "Hello." } };
  return node;
}

const isTerminal = (info: FlowNodeTypeInfo) => info.ports.length === 0;

describe("node types and their output ports", () => {
  it("lists every built-in node type once", () => {
    expect(types.map((info) => info.id).toSorted()).toEqual(
      Object.values(VOICE_NODE_TYPES).toSorted(),
    );
    expect(Object.keys(VOICE_NODE_PORTS).toSorted()).toEqual(
      Object.keys(VOICE_NODE_TYPES).toSorted(),
    );
  });

  it("terminal types have no ports and every other type has at least one", () => {
    for (const info of types) {
      const node = newFlowNode({
        type: info.id,
        graph: { nodes: [] },
        catalog,
      });
      const ports = outputPortsOf({ node, catalog });
      if (isTerminal(info)) expect(ports).toEqual([]);
      else expect(ports.length).toBeGreaterThan(0);
    }
  });

  it("port names are unique within a node", () => {
    for (const info of types) {
      const node = newFlowNode({
        type: info.id,
        graph: { nodes: [] },
        catalog,
      });
      const names = outputPortsOf({ node, catalog }).map((port) => port.port);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("the validator reports every declared port of every type as unconnected until it is connected", () => {
    for (const info of types) {
      const node: FlowNode = filled({
        node: newFlowNode({ type: info.id, graph: { nodes: [] }, catalog }),
      });
      // The node under test is the entry; an acknowledge action keeps the flow otherwise acknowledgeable.
      const graph = graphOf({
        entry: node.id,
        nodes: [
          node,
          ...(node.id === "acknowledge" ? [] : [ack("acknowledge-x")]),
        ],
      });
      const reported = validateBuiltIn({ graph })
        .errors.filter(
          (issue) =>
            issue.code === "unconnected-output" && issue.nodeId === node.id,
        )
        .map((issue) => issue.port);
      expect(reported.toSorted()).toEqual(
        outputPortsOf({ node, catalog })
          .map((port) => port.port)
          .toSorted(),
      );
    }
  });

  it("derives list ports from the node's own configuration, with templated names and labels", () => {
    const ports = resolvePorts({
      declarations: VOICE_NODE_PORTS.listen,
      node: {
        intents: [{ id: "yes", label: "Yes" }, { id: "later" }],
        keys: ["1", "#"],
      },
    });
    expect(ports.map((port) => [port.port, port.label])).toEqual([
      ["intent:yes", "Says: Yes"],
      // An intent without a label reads as its id while the node is being filled in.
      ["intent:later", "Says: later"],
      ["1", "Press 1"],
      ["#", "Press #"],
      ["no-answer", "No answer"],
      ["not-understood", "Not understood"],
    ]);
  });

  it("configOf drops the envelope", () => {
    const node = newFlowNode({
      type: VOICE_NODE_TYPES.pause,
      graph: { nodes: [] },
      catalog,
    });
    expect(
      configOf({
        node: { ...node, position: { x: 1, y: 2 }, endPorts: ["next"] },
      }),
    ).toEqual({ seconds: 1 });
  });
});
