import { describe, expect, it } from "bun:test";
import { defaultCallFlowGraph, type FlowGraph } from "@checkstack/voice-common";
import { compileForCall } from "./compile-for-call";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const orphaned: FlowGraph = {
  entryNodeId: "gone",
  nodes: [{ id: "gone", type: "unplugged.thing" }],
  edges: [],
};
const args = {
  locale: "en",
  variables: { "problem.title": "T", "system.name": "S" },
  nodes,
};

describe("compileForCall", () => {
  it("compiles a flow whose node types are installed, keeping its id", async () => {
    const result = await compileForCall({
      ...args,
      graph: defaultCallFlowGraph(),
      flowId: "f1",
      isDraft: false,
      onFallback: () => {},
    });
    expect(result.flowId).toBe("f1");
    expect(result.compiled).toMatchObject({
      flowId: "f1",
      entryNodeId: "alert",
    });
  });

  it("runs the built-in default when a SAVED flow uses a node type that left, and says why", async () => {
    const reasons: string[] = [];
    const result = await compileForCall({
      ...args,
      graph: orphaned,
      flowId: "f1",
      isDraft: false,
      onFallback: ({ reason }) => reasons.push(reason),
    });
    expect(result.flowId).toBeNull();
    expect(result.compiled).toMatchObject({
      flowId: "built-in",
      entryNodeId: "alert",
    });
    expect(reasons[0]).toContain(
      'type "unplugged.thing", which is not installed',
    );
  });

  it("rejects a draft that cannot run instead of silently calling something else", async () => {
    await expect(
      compileForCall({
        ...args,
        graph: orphaned,
        flowId: null,
        isDraft: true,
        onFallback: () => {},
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("not installed"),
    });
  });

  it("does not hide a failure that is not a node problem", async () => {
    const broken = {
      ...args,
      nodes: {
        get: () => {
          throw new Error("registry down");
        },
        entries: () => [],
      },
    };
    await expect(
      compileForCall({
        ...broken,
        graph: defaultCallFlowGraph(),
        flowId: "f1",
        isDraft: false,
        onFallback: () => {},
      }),
    ).rejects.toThrow("registry down");
  });
});
