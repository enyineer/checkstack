import { describe, expect, it } from "bun:test";
import {
  initialInterpreterState,
  MAX_DETAIL_ERROR_CHARS,
  MAX_DETAIL_TEXT_CHARS,
  MAX_DETAIL_TOOLS,
  type AssistantDetails,
} from "@checkstack/voice-common";
import { compileCallFlow } from "@checkstack/voice-backend-api";
import { sanitizeDetails } from "./assistant-details";
import {
  applyCallEvent,
  MAX_CALL_DETAIL_CHARS,
  type CallStateInput,
} from "./call-state";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const report = (change: Partial<AssistantDetails> = {}): AssistantDetails => ({
  totalMs: 1,
  requests: [],
  tools: [],
  dropped: [],
  ...change,
});

describe("sanitizeDetails (an engine's report is not trusted)", () => {
  it("removes credentials and cuts every field and list", () => {
    const secret = "sk-live-0123456789abcdef";
    const long = `Authorization: Bearer ${secret} ${"word ".repeat(2000)}`;
    const safe = sanitizeDetails(
      report({
        requests: [{ ms: 1, text: long, error: { message: long } }],
        tools: Array.from({ length: 40 }, () => ({
          name: "t",
          ms: 1,
          error: long,
        })),
        problem: { kind: "request", message: long },
      }),
    )!;
    expect(JSON.stringify(safe)).not.toContain(secret);
    expect(safe.tools).toHaveLength(MAX_DETAIL_TOOLS);
    expect(safe.requests[0]!.text!.length).toBeLessThanOrEqual(
      MAX_DETAIL_TEXT_CHARS,
    );
    expect(safe.problem!.message.length).toBeLessThanOrEqual(
      MAX_DETAIL_ERROR_CHARS,
    );
  });

  it("drops a report that is not one", () => {
    expect(
      sanitizeDetails(report({ totalMs: "soon" as unknown as number })),
    ).toBeUndefined();
  });
});

describe("the details one call record keeps", () => {
  it("drops the oldest model texts over the budget, never the facts", async () => {
    const nodes = createBuiltInFlowNodeTypeRegistry();
    const compiledFlow = await compileCallFlow({
      flow: {
        id: "f",
        graph: {
          entryNodeId: "bye",
          nodes: [{ id: "bye", type: "voice.hangup" }],
          edges: [],
        },
      },
      locale: "en",
      variables: {},
      nodes,
    });
    let call: CallStateInput = {
      status: "answered",
      outcome: null,
      digits: [],
      timeline: [],
      interpreterState: initialInterpreterState(),
      compiledFlow,
    };
    const text = "x".repeat(MAX_DETAIL_TEXT_CHARS);
    const details = report({
      requests: Array.from({ length: 8 }, () => ({ ms: 1, text })),
    });
    for (let turn = 0; turn < 20; turn++) {
      call = {
        ...call,
        ...applyCallEvent({
          call,
          nodes,
          event: {
            callId: "c",
            at: "2026-01-01T00:00:00.000Z",
            type: "speech",
            stepId: "bye",
            text: "hi",
            confidence: 1,
            reply: { kind: "speak", text: "ok", details },
          },
        }),
      };
    }
    const kept = call.timeline.flatMap((entry) =>
      entry.details ? [entry.details] : [],
    );
    expect(kept).toHaveLength(20);
    expect(JSON.stringify(kept).length).toBeLessThan(
      MAX_CALL_DETAIL_CHARS + 10_000,
    );
    expect(kept[0]!.requests[0]!.text).toBeUndefined();
    expect(kept.at(-1)!.requests[0]!.text).toBe(text);
  });
});
