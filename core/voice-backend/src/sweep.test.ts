import { describe, expect, it } from "bun:test";
import { STUCK_CALL_AFTER_MS, sweepStuckCallsJob, stuckBefore } from "./sweep";
import { applyCallEvent } from "./call-state";
import { compileCallFlow } from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  type FlowGraph,
} from "@checkstack/voice-common";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();

describe("stuck call sweep", () => {
  it("counts a call as lost after the bound, measured from now", () => {
    const now = new Date("2026-01-01T01:00:00Z");
    expect(stuckBefore({ now }).getTime()).toBe(
      now.getTime() - STUCK_CALL_AFTER_MS,
    );
    // The platform's own deadline for one call is 15 minutes: the bound must sit past it.
    expect(STUCK_CALL_AFTER_MS).toBeGreaterThan(15 * 60_000);
  });

  it("runs once a minute under a stable job id", () => {
    expect(sweepStuckCallsJob).toEqual({
      id: "sweep-stuck-calls",
      label: "End phone calls that got stuck",
      intervalSeconds: 60,
    });
  });

  it("ends a call through the normal failed event, recording the reason, and ignores it when already ended", async () => {
    const graph: FlowGraph = {
      entryNodeId: "h",
      nodes: [{ id: "h", type: "voice.hangup" }],
      edges: [],
    };
    const compiledFlow = await compileCallFlow({
      flow: { id: "f", graph },
      locale: "en",
      variables: {},
      nodes,
    });
    const call = {
      status: "placing" as const,
      outcome: null,
      digits: [],
      timeline: [],
      interpreterState: initialInterpreterState(),
      compiledFlow,
    };
    const event = {
      type: "failed" as const,
      callId: "c",
      at: "2026-01-01T01:00:00Z",
      failure: { cause: "unknown" as const, message: "no result from provider" },
    };
    const first = applyCallEvent({ call, event, nodes });
    expect(first).toMatchObject({
      status: "failed",
      finished: true,
      acknowledged: false,
    });
    expect(first.timeline.at(-1)).toMatchObject({
      status: "failed",
      detail: "no result from provider",
    });
    const second = applyCallEvent({
      call: { ...call, status: "failed" },
      event,
      nodes,
    });
    expect(second.timeline).toEqual([]);
  });
});
