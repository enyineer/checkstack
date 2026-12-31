import { describe, expect, it } from "bun:test";
import { validateBuiltIn } from "../../../voice-common/src/test-fixtures";
import { criticalFlowGraph } from "./oncall-voice";

describe("critical call flow seed", () => {
  it("passes the call-flow validator with no errors or warnings", () => {
    expect(validateBuiltIn({ graph: criticalFlowGraph() })).toEqual({
      errors: [],
      warnings: [],
      valid: true,
    });
  });

  it("tells the new model: acknowledge, escalate, repeat, no-answer hangs up", () => {
    const graph = criticalFlowGraph();
    const text = JSON.stringify(graph);
    expect(text).toContain("Press 2 to escalate to the next person");
    expect(text).toContain("Escalating to the next person.");
    expect(text).not.toContain("backup");
    const outcomes = graph.nodes.filter((n) => n.type.endsWith("action"));
    for (const node of outcomes) {
      expect(graph.edges.some((e) => e.from.nodeId === node.id)).toBe(false);
    }
  });
});
