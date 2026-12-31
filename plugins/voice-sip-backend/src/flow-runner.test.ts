import { describe, expect, it } from "bun:test";
import {
  compileCallFlow as compileFlow,
  type TtsResult,
  type TtsSynthesizer,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import type { CompiledCallFlow, FlowGraph } from "@checkstack/voice-common";
import { runFlow, ttsToPcm, type FlowCall } from "./flow-runner";
import type { GatherArgs, GatherResult } from "./outbound-call";
import { tonePcm } from "./rtp/tone";

import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const compileCallFlow = (
  args: Omit<Parameters<typeof compileFlow>[0], "nodes">,
) => compileFlow({ ...args, nodes });

const VARIABLES = { "problem.title": "Disk full", "system.name": "db-1" };

const defaultGraph: FlowGraph = {
  entryNodeId: "alert",
  nodes: [
    {
      id: "alert",
      type: "voice.keypress",
      prompt: {
        en: "Alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, 2 to decline, 9 to repeat.",
      },
      keys: ["1", "2", "9"],
      timeoutSeconds: 8,
      maxRetries: 2,
    },
    {
      id: "ack",
      type: "voice.action",
      action: "acknowledge",
      confirm: { en: "Acknowledged." },
    },
    {
      id: "decline",
      type: "voice.action",
      action: "decline",
      confirm: { en: "Declined." },
    },
  ],
  edges: [
    { from: { nodeId: "alert", port: "1" }, to: "ack" },
    { from: { nodeId: "alert", port: "2" }, to: "decline" },
    { from: { nodeId: "alert", port: "9" }, to: "alert" },
    { from: { nodeId: "alert", port: "no-answer" }, to: "alert" },
    { from: { nodeId: "alert", port: "invalid" }, to: "alert" },
  ],
};
const defaultFlow = await compileCallFlow({
  flow: { id: "default", graph: defaultGraph },
  locale: "en",
  variables: VARIABLES,
});

/** TTS stub that records every text and returns a short PCM clip. */
function stubTts() {
  const texts: string[] = [];
  const tts: TtsSynthesizer = wholeSynthesizer({
    synthesize: async ({ text }): Promise<TtsResult> => {
      texts.push(text);
      return {
        audio: tonePcm({ ms: 100 }),
        format: "pcm_s16le_8k",
        durationMs: 100,
      };
    },
  });
  return { tts, texts };
}

/** Consume a prompt as a real call does when it plays it. */
async function play(prompt: GatherArgs["promptPcm"]) {
  if (prompt === undefined || prompt instanceof Uint8Array) return;
  for await (const pcm of prompt) void pcm;
}

/** A scripted call: each gather pops the next answer. */
function fakeCall({ answers }: { answers: GatherResult[] }) {
  const log: string[] = [];
  let ended = false;
  const call: FlowCall = {
    get hasEnded() {
      return ended;
    },
    say: async () => {
      log.push("say");
      return "completed";
    },
    pause: async ({ ms }) => {
      log.push(`pause:${ms}`);
    },
    answerPause: async ({ minMs, maxMs }) => {
      log.push(`answerPause:${minMs}:${maxMs}`);
    },
    gather: async (args: GatherArgs) => {
      await play(args.promptPcm);
      const answer = answers.shift() ?? {
        reason: "timeout" as const,
        digits: "",
      };
      log.push(
        `gather:${args.promptPcm === undefined ? "noprompt" : "prompt"}:${args.timeoutMs}`,
      );
      if (answer.reason === "hangup") ended = true;
      return answer;
    },
    listen: async () => ({ reason: "timeout" as const }),
    think: () => ({
      interrupted: new Promise<never>(() => {}),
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
  return { call, log };
}

async function run({
  flow = defaultFlow,
  answers,
  signal,
}: {
  flow?: CompiledCallFlow;
  answers: GatherResult[];
  signal?: AbortSignal;
}) {
  const { call, log } = fakeCall({ answers });
  const { tts, texts } = stubTts();
  const reported: Array<{ stepId: string; digits: string }> = [];
  const result = await runFlow({
    call,
    flow,
    nodes,
    locale: "en",
    tts,
    signal,
    answerPauseMs: 0,
    onInput: async (event) => {
      reported.push(event);
    },
  });
  return { result, log, texts, reported };
}

describe("runFlow", () => {
  it("speaks the rendered prompt, reports the key with the gather step id and confirms", async () => {
    const { result, texts, reported, log } = await run({
      answers: [{ reason: "digits", digits: "1" }],
    });
    expect(texts).toEqual([
      "Alert: Disk full on db-1. Press 1 to acknowledge, 2 to decline, 9 to repeat.",
      "Acknowledged.",
    ]);
    expect(reported).toEqual([{ stepId: "alert", digits: "1" }]);
    expect(result.state.outcome).toBe("acknowledge");
    expect(result.stoppedBy).toBe("flow_finished");
    expect(log).toEqual(["gather:prompt:8000", "say"]);
  });

  it("says the answer was not recorded instead of confirming it", async () => {
    const { call } = fakeCall({
      answers: [{ reason: "digits", digits: "1" }],
    });
    const { tts, texts } = stubTts();
    const result = await runFlow({
      call,
      flow: defaultFlow,
      nodes,
      locale: "en",
      tts,
      answerPauseMs: 0,
      onInput: async () => false,
    });
    expect(result.stoppedBy).toBe("answer_not_stored");
    expect(texts.at(-1)).toContain("could not be recorded");
    expect(texts).not.toContain("Acknowledged.");
  });

  it("maps key 2 to decline", async () => {
    const { result } = await run({
      answers: [{ reason: "digits", digits: "2" }],
    });
    expect(result.state.outcome).toBe("decline");
  });

  it("repeats on key 9, then acknowledges", async () => {
    const { result, reported, texts } = await run({
      answers: [
        { reason: "digits", digits: "9" },
        { reason: "digits", digits: "1" },
      ],
    });
    expect(reported.map((event) => event.digits)).toEqual(["9", "1"]);
    expect(texts.filter((text) => text.startsWith("Alert:")).length).toBe(2);
    expect(result.state.outcome).toBe("acknowledge");
  });

  it("says the invalid-key message and re-asks on an unknown key", async () => {
    const { result, texts } = await run({
      answers: [
        { reason: "digits", digits: "7" },
        { reason: "digits", digits: "1" },
      ],
    });
    expect(texts).toContain("Sorry, that key is not valid.");
    expect(result.state.outcome).toBe("acknowledge");
  });

  it("reports empty input for every timeout and ends as timeout after maxRepeats", async () => {
    const { result, reported } = await run({
      answers: [
        { reason: "timeout", digits: "" },
        { reason: "timeout", digits: "" },
        { reason: "timeout", digits: "" },
      ],
    });
    expect(reported).toEqual([
      { stepId: "alert", digits: "" },
      { stepId: "alert", digits: "" },
      { stepId: "alert", digits: "" },
    ]);
    expect(result.state.outcome).toBe("timeout");
  });

  it("stops with callee_hung_up when the callee hangs up mid-prompt", async () => {
    const { result, reported } = await run({
      answers: [{ reason: "hangup", digits: "" }],
    });
    expect(result.stoppedBy).toBe("callee_hung_up");
    expect(result.state.outcome).toBe("hangup");
    expect(reported).toEqual([]);
  });

  it("follows connections and pause nodes and honors a say-only flow", async () => {
    const flow = await compileCallFlow({
      flow: {
        id: "multi",
        graph: {
          entryNodeId: "intro",
          nodes: [
            {
              id: "intro",
              type: "voice.say",
              source: "fixed",
              text: { en: "Hello {{system.name}}." },
            },
            { id: "wait", type: "voice.pause", seconds: 2 },
            {
              id: "menu",
              type: "voice.keypress",
              prompt: { en: "Press 3 for details." },
              keys: ["3"],
              timeoutSeconds: 5,
              maxRetries: 0,
            },
            {
              id: "details",
              type: "voice.say",
              source: "fixed",
              text: { en: "Details here." },
            },
            { id: "bye", type: "voice.hangup", text: { en: "Goodbye." } },
          ],
          edges: [
            { from: { nodeId: "intro", port: "next" }, to: "wait" },
            { from: { nodeId: "wait", port: "next" }, to: "menu" },
            { from: { nodeId: "menu", port: "3" }, to: "details" },
            { from: { nodeId: "menu", port: "no-answer" }, to: "bye" },
            { from: { nodeId: "menu", port: "invalid" }, to: "bye" },
            { from: { nodeId: "details", port: "next" }, to: "bye" },
          ],
        },
      },
      locale: "en",
      variables: VARIABLES,
    });
    const { result, texts, log } = await run({
      flow,
      answers: [{ reason: "digits", digits: "3" }],
    });
    expect(texts).toEqual([
      "Hello db-1.",
      "Press 3 for details.",
      "Details here.",
      "Goodbye.",
    ]);
    expect(log[0]).toBe("say");
    expect(log[1]).toBe("pause:2000");
    expect(result.state.outcome).toBe("hangup");
  });

  it("answers a listen step by key press", async () => {
    const flow = await compileCallFlow({
      flow: {
        id: "listen",
        graph: {
          entryNodeId: "voice",
          nodes: [
            {
              id: "voice",
              type: "voice.listen",
              prompt: { en: "Say acknowledge or press 1." },
              timeoutSeconds: 6,
              maxSeconds: 5,
              mode: "keywords",
              keys: ["1"],
              intents: [],
              maxRetries: 0,
            },
            {
              id: "ack",
              type: "voice.action",
              action: "acknowledge",
            },
          ],
          edges: [{ from: { nodeId: "voice", port: "1" }, to: "ack" }],
        },
      },
      locale: "en",
      variables: VARIABLES,
    });
    const { result, reported } = await run({
      flow,
      answers: [{ reason: "digits", digits: "1" }],
    });
    expect(reported).toEqual([{ stepId: "voice", digits: "1" }]);
    expect(result.state.outcome).toBe("acknowledge");
  });

  it("stops when aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const { result } = await run({ answers: [], signal: controller.signal });
    expect(result.stoppedBy).toBe("aborted");
  });
});

describe("ttsToPcm", () => {
  it("passes PCM through and expands u-law to 16-bit PCM", async () => {
    const pcm = tonePcm({ ms: 10 });
    expect(
      ttsToPcm({
        result: { audio: pcm, format: "pcm_s16le_8k", durationMs: 10 },
      }),
    ).toBe(pcm);
    const expanded = ttsToPcm({
      result: {
        audio: new Uint8Array([0xff, 0x80, 0x00]),
        format: "g711_ulaw_8k",
        durationMs: 1,
      },
    });
    expect(expanded.length).toBe(6);
    const view = new DataView(
      expanded.buffer,
      expanded.byteOffset,
      expanded.byteLength,
    );
    expect([
      view.getInt16(0, true),
      view.getInt16(2, true),
      view.getInt16(4, true),
    ]).toEqual([0, 32_124, -32_124]);
  });
});

describe("the start of a call", () => {
  it("talks 1.2 s after the pick-up, at most 3 s for a callee who speaks", async () => {
    const { call, log } = fakeCall({ answers: [] });
    const { tts } = stubTts();
    await runFlow({
      call,
      flow: defaultFlow,
      nodes,
      locale: "en",
      tts,
      onInput: async () => {},
    });
    expect(log[0]).toBe("answerPause:1200:3000");
  });
});
