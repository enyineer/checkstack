import { describe, expect, it } from "bun:test";
import { compileCallFlow } from "@checkstack/voice-backend-api";
import {
  defaultCallFlowGraph,
  initialInterpreterState,
  type CallEvent,
} from "@checkstack/voice-common";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";
import {
  applyCallEvent,
  type CallStateInput,
  type CallStateUpdate,
} from "./call-state";

const nodes = createBuiltInFlowNodeTypeRegistry();

const compiledFlow = await compileCallFlow({
  flow: { id: "f", graph: defaultCallFlowGraph() },
  locale: "en",
  variables: { "problem.title": "T", "system.name": "S" },
  nodes,
});

const fresh = (): CallStateInput => ({
  status: "queued",
  outcome: null,
  digits: [],
  timeline: [],
  interpreterState: initialInterpreterState(),
  compiledFlow,
});

const at = "2026-01-01T00:00:00.000Z";
const ev = (
  event: { type: CallEvent["type"] } & Record<string, unknown>,
): CallEvent =>
  ({
    callId: "c1",
    at,
    ...(event.type === "failed"
      ? { failure: { cause: "unknown", message: "x" } }
      : {}),
    ...event,
  }) as CallEvent;

function play({ events }: { events: CallEvent[] }): {
  call: CallStateInput;
  last: CallStateUpdate;
} {
  let call = fresh();
  let last!: CallStateUpdate;
  for (const event of events) {
    last = applyCallEvent({ call, event, nodes });
    call = { ...call, ...last };
  }
  return { call, last };
}

describe("applyCallEvent", () => {
  it("walks ringing -> answered and starts the interpreter", () => {
    const { call } = play({
      events: [ev({ type: "ringing" }), ev({ type: "answered" })],
    });
    expect(call.status).toBe("answered");
    expect(call.interpreterState.status).toBe("waiting");
    expect(call.timeline.map((t) => t.status)).toEqual(["ringing", "answered"]);
  });

  it("keeps a call answered when ringing is reported late", () => {
    const { call } = play({
      events: [ev({ type: "answered" }), ev({ type: "ringing" })],
    });
    expect(call.status).toBe("answered");
  });

  it("derives an acknowledge outcome from key 1 and flags it once", () => {
    const { call, last } = play({
      events: [
        ev({ type: "answered" }),
        ev({ type: "digits", stepId: "alert", digits: "1" }),
      ],
    });
    expect(last.acknowledged).toBe(true);
    expect(call.outcome).toBe("acknowledge");
    expect(call.digits).toEqual(["1"]);
    const again = applyCallEvent({
      call,
      nodes,
      event: ev({ type: "digits", stepId: "alert", digits: "1" }),
    });
    expect(again.acknowledged).toBe(false);
  });

  it("derives escalate from key 2 of the default flow", () => {
    const { call, last } = play({
      events: [
        ev({ type: "answered" }),
        ev({ type: "digits", stepId: "alert", digits: "2" }),
      ],
    });
    expect(call.outcome).toBe("escalate");
    expect(last.acknowledged).toBe(false);
  });

  it("starts the flow itself when a provider reports digits without answered", () => {
    const { call } = play({
      events: [ev({ type: "digits", stepId: "alert", digits: "1" })],
    });
    expect(call.outcome).toBe("acknowledge");
    expect(call.status).toBe("answered");
  });

  it("records a hangup outcome when the call completes before a key was pressed", () => {
    const { call, last } = play({
      events: [ev({ type: "answered" }), ev({ type: "completed" })],
    });
    expect(call.outcome).toBe("hangup");
    expect(call.status).toBe("completed");
    expect(last.finished).toBe(true);
  });

  it("keeps the acknowledge outcome when the call completes after it", () => {
    const { call } = play({
      events: [
        ev({ type: "answered" }),
        ev({ type: "digits", stepId: "alert", digits: "1" }),
        ev({ type: "completed" }),
      ],
    });
    expect(call.outcome).toBe("acknowledge");
  });

  it("maps no_answer, busy and failed to terminal statuses without an outcome", () => {
    for (const type of ["no_answer", "busy", "failed"] as const) {
      const { call, last } = play({ events: [ev({ type, detail: "x" })] });
      expect(call.status).toBe(type);
      expect(call.outcome).toBeNull();
      expect(last.finished).toBe(true);
    }
  });

  it("ignores every event once the call ended", () => {
    const { call } = play({ events: [ev({ type: "failed" })] });
    const late = applyCallEvent({
      call,
      nodes,
      event: ev({ type: "digits", stepId: "alert", digits: "1" }),
    });
    expect(late.outcome).toBeNull();
    expect(late.acknowledged).toBe(false);
    expect(late.digits).toEqual([]);
  });

  it("derives a timeout outcome after the repeats ran out", () => {
    const timeoutKey = ev({ type: "digits", stepId: "alert", digits: "7" });
    const { call } = play({
      events: [ev({ type: "answered" }), timeoutKey, timeoutKey, timeoutKey],
    });
    expect(call.outcome).toBe("timeout");
  });

  it("records spoken answers in the timeline", () => {
    const { call } = play({
      events: [
        ev({ type: "answered" }),
        ev({ type: "speech", stepId: "alert", text: "yes", confidence: 0.9 }),
      ],
    });
    expect(call.timeline.some((t) => t.detail === 'heard "yes"')).toBe(true);
  });
});

const listenFlow = await compileCallFlow({
  flow: {
    id: "f",
    graph: {
      entryNodeId: "ask",
      nodes: [
        {
          id: "ask",
          type: "voice.listen",
          prompt: { en: "Can you take this?" },
          timeoutSeconds: 6,
          maxSeconds: 6,
          mode: "assistant",
          keys: [],
          intents: [
            {
              id: "acknowledge",
              label: "Acknowledge",
              phrases: { en: ["yes"] },
            },
          ],
          maxRetries: 1,
        },
        {
          id: "ack",
          type: "voice.action",
          action: "acknowledge",
        },
        { id: "bye", type: "voice.hangup" },
      ],
      edges: [
        { from: { nodeId: "ask", port: "intent:acknowledge" }, to: "ack" },
        { from: { nodeId: "ask", port: "no-answer" }, to: "bye" },
        { from: { nodeId: "ask", port: "not-understood" }, to: "ask" },
      ],
    },
  },
  locale: "en",
  variables: {},
  nodes,
});

describe("applyCallEvent: spoken answers", () => {
  const listening = (): CallStateInput => ({
    ...fresh(),
    compiledFlow: listenFlow,
  });
  const speech = (extra: Record<string, unknown>) =>
    ev({
      type: "speech",
      stepId: "ask",
      text: "sure thing",
      confidence: 0.9,
      ...extra,
    } as never);

  it("acknowledges on a phrase the provider transcribed itself (Twilio): no transcription here", () => {
    let call = listening();
    for (const event of [
      ev({ type: "answered" }),
      speech({ text: "yes please" }),
    ]) {
      call = { ...call, ...applyCallEvent({ call, event, nodes }) };
    }
    expect(call.outcome).toBe("acknowledge");
    expect(call.timeline.at(-2)?.detail).toContain('heard "yes please"');
  });

  it("replays the assistant's decision carried by the event, so the platform ends the call the way the provider did", () => {
    let call = listening();
    for (const event of [
      ev({ type: "answered" }),
      speech({
        text: "I'll take care of it",
        reply: { kind: "intent", intent: "acknowledge" },
      }),
    ]) {
      call = { ...call, ...applyCallEvent({ call, event, nodes }) };
    }
    expect(call.outcome).toBe("acknowledge");
  });

  it("notes on the timeline that it asked before taking the alert", () => {
    let call = listening();
    for (const event of [
      ev({ type: "answered" }),
      speech({ reply: { kind: "intent", intent: "acknowledge" } }),
    ]) {
      call = { ...call, ...applyCallEvent({ call, event, nodes }) };
    }
    expect(call.outcome).toBeNull();
    expect(call.timeline.at(-1)?.detail).toBe(
      "asked whether to take the alert before taking it",
    );
  });

  it("ignores an assistant decision for an intent the node does not offer", () => {
    let call = listening();
    for (const event of [
      ev({ type: "answered" }),
      speech({ reply: { kind: "intent", intent: "hangup" } }),
    ]) {
      call = { ...call, ...applyCallEvent({ call, event, nodes }) };
    }
    expect(call.outcome).toBeNull();
    expect(call.interpreterState.status).toBe("waiting");
  });

  it.each([
    ["not-understood", "it did not understand what was said"],
    ["claimed-change", "it claimed to have changed something"],
    ["cut-off", "its reply was cut off at the length limit"],
    ["action-not-offered", "it chose an answer this step does not offer"],
    // What older call records hold.
    ["nothing-usable", "it gave no answer the call can use"],
  ])("tells in the timeline why there was no answer (%s)", (reason, words) => {
    let call = listening();
    for (const event of [
      ev({ type: "answered" }),
      speech({ reply: { kind: "unanswered", reason } }),
    ]) {
      call = { ...call, ...applyCallEvent({ call, event, nodes }) };
    }
    expect(call.timeline.at(-1)?.detail).toContain(`no answer: ${words}`);
  });
});
