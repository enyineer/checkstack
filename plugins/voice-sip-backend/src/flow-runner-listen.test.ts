import { describe, expect, it } from "bun:test";
import {
  compileCallFlow as compileFlow,
  type CallResponder,
  type SpeechTranscriber,
  type TtsSynthesizer,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import { type SpeechReply } from "@checkstack/voice-common";
import type { FlowGraph } from "@checkstack/voice-common";
import { runFlow, type FlowCall } from "./flow-runner";
import type { GatherResult, ListenResult } from "./outbound-call";
import { tonePcm } from "./test-support/audio";

import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const compileCallFlow = (
  args: Omit<Parameters<typeof compileFlow>[0], "nodes">,
) => compileFlow({ ...args, nodes });

const listenGraph = (mode: "keywords" | "assistant"): FlowGraph => ({
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.listen",
      prompt: { en: "Can you take this? Say yes or no." },
      timeoutSeconds: 6,
      maxSeconds: 5,
      mode,
      keys: ["1"],
      intents: [
        {
          id: "acknowledge",
          label: "Acknowledge",
          phrases: { en: ["yes", "acknowledge"] },
        },
        { id: "decline", label: "Decline", phrases: { en: ["no"] } },
      ],
      maxRetries: 1,
    },
    {
      id: "ack",
      type: "voice.action",
      action: "acknowledge",
      confirm: { en: "Thanks." },
    },
    {
      id: "decline",
      type: "voice.action",
      action: "decline",
    },
  ],
  edges: [
    { from: { nodeId: "ask", port: "intent:acknowledge" }, to: "ack" },
    { from: { nodeId: "ask", port: "intent:decline" }, to: "decline" },
    { from: { nodeId: "ask", port: "1" }, to: "ack" },
    { from: { nodeId: "ask", port: "not-understood" }, to: "ask" },
  ],
});

const tts: TtsSynthesizer = wholeSynthesizer({
  synthesize: async () => ({
    audio: tonePcm({ ms: 50 }),
    format: "pcm_s16le_8k",
    durationMs: 50,
  }),
});

interface Script {
  listens?: ListenResult[];
  gathers?: GatherResult[];
  transcripts?: Array<{ text: string; confidence: number } | undefined>;
  sttAvailable?: boolean;
  reply?: SpeechReply | undefined;
  /** The recognition can listen along. */
  streams?: boolean;
}

async function run({
  mode,
  script,
}: {
  mode: "keywords" | "assistant";
  script: Script;
}) {
  const listens = [...(script.listens ?? [])];
  const gathers = [...(script.gathers ?? [])];
  const transcripts = [...(script.transcripts ?? [])];
  const log: string[] = [];
  const hintsSeen: Array<readonly string[] | undefined> = [];
  const asked: string[] = [];
  let ended = false;
  const call: FlowCall = {
    get hasEnded() {
      return ended;
    },
    say: async () => "completed",
    pause: async () => {},
    answerPause: async () => {},
    gather: async () => {
      log.push("gather");
      return gathers.shift() ?? { reason: "timeout", digits: "" };
    },
    listen: async ({ openStream }) => {
      log.push("listen");
      const next = listens.shift() ?? { reason: "timeout" as const };
      if (next.reason === "speech" && openStream) {
        next.stream = openStream({});
      }
      if (next.reason === "hangup") ended = true;
      return next;
    },
    think: () => ({
      interrupted: new Promise(() => {}),
      pressed: undefined,
      interject: async () => false,
      hold: () => {},
      resume: () => {},
      stop: async () => {},
    }),
    hangup: async () => {
      ended = true;
    },
  };
  const stt: SpeechTranscriber = {
    available: async () => script.sttAvailable ?? true,
    transcribe: async ({ hints }) => {
      hintsSeen.push(hints);
      return transcripts.shift();
    },
  };
  if (script.streams) {
    stt.openStream = ({ hints }) => {
      hintsSeen.push(hints);
      return {
        push: () => {},
        finish: async () => {
          log.push("finish stream");
          return transcripts.shift();
        },
        abort: () => {},
      };
    };
  }
  const assistant: CallResponder = {
    respond: async ({ transcript }) => {
      asked.push(transcript);
      return script.reply;
    },
  };
  const spoken: Array<{
    stepId: string;
    text: string;
    confidence: number;
    reply?: SpeechReply;
  }> = [];
  const input: Array<{ stepId: string; digits: string }> = [];
  const result = await runFlow({
    call,
    nodes,
    flow: await compileCallFlow({
      flow: { id: "f", graph: listenGraph(mode) },
      locale: "en",
      variables: {},
    }),
    locale: "en",
    tts,
    answerPauseMs: 0,
    speech: { stt, assistant },
    onInput: async (event) => void input.push(event),
    onSpeech: async (event) => void spoken.push(event),
  });
  return { result, log, spoken, input, hintsSeen, asked };
}

const SPEECH_PCM = tonePcm({ ms: 800 });
const heard = {
  reason: "speech" as const,
  pcm: SPEECH_PCM,
  endedBy: "silence" as const,
  quietMs: 900,
};

describe("runFlow: listen steps with speech recognition", () => {
  it("finishes the recognition that listened along instead of transcribing again", async () => {
    const { result, log, spoken, hintsSeen } = await run({
      mode: "keywords",
      script: {
        streams: true,
        listens: [{ ...heard }],
        transcripts: [{ text: "Yes", confidence: 0.9 }],
      },
    });
    expect(result.state.outcome).toBe("acknowledge");
    expect(log).toContain("finish stream");
    expect(hintsSeen).toEqual([["yes", "acknowledge", "no"]]);
    expect(spoken).toMatchObject([{ text: "Yes" }]);
  });

  it("maps a spoken phrase to its action with the cheap matcher, without asking the assistant", async () => {
    const { result, spoken, asked, hintsSeen } = await run({
      mode: "assistant",
      script: {
        listens: [heard],
        transcripts: [{ text: "Yes, I acknowledge", confidence: 0.9 }],
      },
    });
    expect(result.state.outcome).toBe("acknowledge");
    expect(spoken).toMatchObject([
      { stepId: "ask", text: "Yes, I acknowledge", confidence: 0.9 },
    ]);
    expect(asked).toEqual([]);
    // The step's own phrases bias recognition.
    expect(hintsSeen[0]).toEqual(["yes", "acknowledge", "no"]);
  });

  it("asks the assistant only in assistant mode and only when no phrase matched", async () => {
    const { result, spoken, asked } = await run({
      mode: "assistant",
      script: {
        listens: [heard],
        transcripts: [{ text: "I will handle it", confidence: 0.8 }],
        reply: { kind: "intent", intent: "acknowledge" },
      },
    });
    expect(asked).toEqual(["I will handle it"]);
    expect(spoken[0]).toMatchObject({
      reply: { kind: "intent", intent: "acknowledge" },
    });
    expect(result.state.outcome).toBe("acknowledge");

    const keywords = await run({
      mode: "keywords",
      script: {
        listens: [heard],
        transcripts: [{ text: "I will handle it", confidence: 0.8 }],
        reply: { kind: "intent", intent: "acknowledge" },
      },
    });
    expect(keywords.asked).toEqual([]);
    // Not understood: asked again, then nobody answered. Never acknowledged.
    expect(keywords.result.state.outcome).toBe("timeout");
  });

  it("speaks the assistant's answer and listens again", async () => {
    const { result, spoken } = await run({
      mode: "assistant",
      script: {
        listens: [heard, heard],
        transcripts: [
          { text: "what is wrong", confidence: 0.9 },
          { text: "no", confidence: 0.9 },
        ],
        reply: { kind: "speak", text: "The checkout service is down." },
      },
    });
    expect(spoken[0]).toMatchObject({
      reply: { kind: "speak", text: "The checkout service is down." },
    });
    expect(result.state.outcome).toBe("decline");
  });

  it("lets a key press win over speech", async () => {
    const { result, input, spoken } = await run({
      mode: "assistant",
      script: { listens: [{ reason: "digits", digits: "1" }] },
    });
    expect(input).toEqual([{ stepId: "ask", digits: "1" }]);
    expect(spoken).toEqual([]);
    expect(result.state.outcome).toBe("acknowledge");
  });

  it("reports nobody speaking as a timeout", async () => {
    const { result, input } = await run({
      mode: "keywords",
      script: { listens: [{ reason: "timeout" }] },
    });
    expect(input).toEqual([{ stepId: "ask", digits: "" }]);
    expect(result.state.outcome).toBe("timeout");
  });

  it("treats an answer that could not be transcribed as not understood and asks again", async () => {
    const { result, spoken } = await run({
      mode: "keywords",
      script: {
        listens: [heard, heard],
        transcripts: [undefined, { text: "yes", confidence: 0.9 }],
      },
    });
    expect(spoken[0]).toMatchObject({
      stepId: "ask",
      text: "",
      confidence: 0,
    });
    expect(result.state.outcome).toBe("acknowledge");
  });

  it("stops when the caller hangs up while listening", async () => {
    const { result } = await run({
      mode: "assistant",
      script: { listens: [{ reason: "hangup" }] },
    });
    expect(result.stoppedBy).toBe("callee_hung_up");
  });
});

describe("runFlow: listen steps without speech recognition", () => {
  it("falls back to a key press when the engine or model is not ready (never records, never crashes)", async () => {
    const { result, log, input } = await run({
      mode: "assistant",
      script: {
        sttAvailable: false,
        gathers: [{ reason: "digits", digits: "1" }],
      },
    });
    expect(log).toEqual(["gather"]);
    expect(input).toEqual([{ stepId: "ask", digits: "1" }]);
    expect(result.state.outcome).toBe("acknowledge");
  });

  it("falls back to a key press without any speech services", async () => {
    const answers = [{ reason: "digits" as const, digits: "1" }];
    const call: FlowCall = {
      hasEnded: false,
      say: async () => "completed",
      pause: async () => {},
    answerPause: async () => {},
      gather: async () => answers.shift()!,
      listen: async () => {
        throw new Error("must not record");
      },
      think: () => ({
        interrupted: new Promise<never>(() => {}),
        pressed: undefined,
        interject: async () => false,
        hold: () => {},
        resume: () => {},
        stop: async () => {},
      }),
      hangup: async () => {},
    };
    const result = await runFlow({
      call,
      nodes,
      flow: await compileCallFlow({
        flow: { id: "f", graph: listenGraph("keywords") },
        locale: "en",
        variables: {},
      }),
      locale: "en",
      tts,
      answerPauseMs: 0,
      onInput: async () => {},
    });
    expect(result.state.outcome).toBe("acknowledge");
  });
});
