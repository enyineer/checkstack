import { describe, expect, it } from "bun:test";
import { compileCallFlow } from "@checkstack/voice-backend-api";
import type { FlowGraph } from "@checkstack/voice-common";
import {
  canReadCall,
  testCallCoolingDown,
  withComposed,
  TEST_CALL_COOLDOWN_MS,
} from "./call-service";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();

describe("canReadCall", () => {
  it("lets only the person the call was placed to read it (global rule holder, team member, other, service)", () => {
    expect(canReadCall({ callUserId: "alice", requesterId: "alice" })).toBe(
      true,
    );
    expect(canReadCall({ callUserId: "alice", requesterId: "bob" })).toBe(
      false,
    );
    expect(
      canReadCall({ callUserId: "alice", requesterId: "service-voice" }),
    ).toBe(false);
  });
});

describe("testCallCoolingDown", () => {
  const now = new Date("2026-01-01T00:01:00Z");
  it("blocks a second test call inside the cooldown and allows it after", () => {
    expect(testCallCoolingDown({ lastCallAt: undefined, now })).toBe(false);
    expect(
      testCallCoolingDown({ lastCallAt: new Date(now.getTime() - 5000), now }),
    ).toBe(true);
    expect(
      testCallCoolingDown({
        lastCallAt: new Date(now.getTime() - TEST_CALL_COOLDOWN_MS),
        now,
      }),
    ).toBe(false);
  });
});

describe("withComposed", () => {
  it("replaces the fallback text of a composed step only", async () => {
    const graph: FlowGraph = {
      entryNodeId: "a",
      edges: [{ from: { nodeId: "a", port: "next" }, to: "b" }],
      nodes: [
        {
          id: "a",
          type: "voice.say",
          source: "assistant",
          text: {},
          instruction: { en: "x" },
          fallback: { en: "Fallback" },
        },
        {
          id: "b",
          type: "voice.say",
          source: "fixed",
          text: { en: "Fixed" },
          endPorts: ["next"],
        },
      ],
    };
    const flow = await compileCallFlow({
      flow: { id: "f", graph },
      locale: "en",
      variables: {},
      nodes,
    });
    const out = withComposed({
      flow,
      composed: { a: "Composed", b: "ignored?" },
    });
    expect(out.nodes[0]).toMatchObject({ text: "Composed" });
    expect(out.nodes[1]).toMatchObject({ text: "Fixed" });
    expect(withComposed({ flow, composed: {} }).nodes[0]).toMatchObject({
      text: "Fallback",
    });
  });
});
