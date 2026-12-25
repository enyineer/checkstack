import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  noCallResponder,
  noSpeechTranscriber,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import {
  defaultCallFlowGraph,
  initialInterpreterState,
  type CallEvent,
  type PlaceCallRequest,
} from "@checkstack/voice-common";
import { applyCallEvent, type CallStateInput } from "./call-state";
import { createFakeVoiceProvider, offersFakeProvider } from "./fake-provider";
import { createBuiltInFlowNodeTypeRegistry } from "./flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();

const flow = await compileCallFlow({
  flow: { id: "f", graph: defaultCallFlowGraph() },
  locale: "en",
  variables: { "problem.title": "T", "system.name": "S" },
  nodes,
});
const request: PlaceCallRequest = {
  callId: "c1",
  to: "+4915123456789",
  locale: "en",
  flow,
  variables: {},
};

async function place({
  script,
  answer,
}: {
  script?: string;
  answer?: boolean;
}) {
  const provider = createFakeVoiceProvider({
    now: () => new Date("2026-01-01T00:00:00Z"),
  });
  const events: CallEvent[] = [];
  await provider.placeCall({
    config: {
      ...(script === undefined ? {} : { script }),
      ...(answer === undefined ? {} : { answer }),
    },
    request,
    onEvent: async (event) => {
      events.push(event);
    },
    tts: wholeSynthesizer({
      synthesize: async () => ({
        audio: new Uint8Array(),
        format: "pcm_s16le_8k",
        durationMs: 0,
      }),
    }),
    stt: noSpeechTranscriber,
    assistant: noCallResponder,
    flowNodes: nodes,
  });
  let call: CallStateInput = {
    status: "queued",
    outcome: null,
    digits: [],
    timeline: [],
    interpreterState: initialInterpreterState(),
    compiledFlow: flow,
  };
  for (const event of events)
    call = { ...call, ...applyCallEvent({ call, event, nodes }) };
  return { events, call, provider };
}

describe("fake phone provider", () => {
  it("acknowledges with the default script and the platform derives the same outcome", async () => {
    const { events, call } = await place({});
    expect(events.map((e) => e.type)).toEqual([
      "ringing",
      "answered",
      "digits",
      "completed",
    ]);
    expect(call.outcome).toBe("acknowledge");
  });

  it("presses the scripted keys one per prompt (9 repeats, then 2 escalates)", async () => {
    const { call, provider } = await place({ script: "9, 2" });
    expect(call.outcome).toBe("escalate");
    expect(call.digits).toEqual(["9", "2"]);
    expect(
      provider.calls[0]?.commands.filter((c) => c.includes('"gather"')),
    ).toHaveLength(2);
  });

  it("hangs up when nobody presses anything (no answer leads to Hang up)", async () => {
    const { call } = await place({ script: "" });
    expect(call.outcome).toBe("hangup");
  });

  it("reports no_answer when it is told not to answer", async () => {
    const { events, call } = await place({ answer: false });
    expect(events.map((e) => e.type)).toEqual(["ringing", "no_answer"]);
    expect(call.status).toBe("no_answer");
    expect(call.outcome).toBeNull();
  });
});

describe("offersFakeProvider", () => {
  it("never offers the fake provider in production", () => {
    expect(offersFakeProvider({ env: { NODE_ENV: "production" } })).toBe(false);
    expect(offersFakeProvider({ env: { NODE_ENV: "test" } })).toBe(true);
    expect(offersFakeProvider({ env: {} })).toBe(true);
  });

  it("is off in every image, because every image runs in production mode", () => {
    for (const file of ["Dockerfile", "Dockerfile.browser"]) {
      const text = readFileSync(path.join(import.meta.dir, "../../..", file), "utf8");
      expect(text).toMatch(/^ENV NODE_ENV=production$/m);
    }
  });
});
