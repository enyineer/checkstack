/**
 * The sound heard while a spoken answer is worked out, on a real RTP stream over
 * loopback: when it starts, that it loops and fades, and that a key or the
 * hang-up ends it.
 */
import { createSocket } from "node:dgram";
import { afterEach, describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  wholeSynthesizer,
  type CallResponder,
  type SpeechTranscriber,
} from "@checkstack/voice-backend-api";
import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";
import {
  THINKING_CYCLE_MS,
  thinkingSoundPcm,
  type FlowGraph,
  type SpeechReply,
} from "@checkstack/voice-common";
import { runFlow } from "./flow-runner";
import {
  ActiveSipCall,
  THINKING_FADE_MS,
  THINKING_MIN_MS,
  type ListenResult,
} from "./outbound-call";
import { decodeToLinear } from "./rtp/g711";
import { parseRtpPacket } from "./rtp/packet";
import { RtpSession } from "./rtp/session";
import type { SipCall } from "./sip/call";
import type { EndpointLease } from "./sip/endpoint-pool";
import { tonePcm } from "./rtp/tone";

const closers: Array<() => void> = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

interface Frame {
  atMs: number;
  /** Loudest sample of the 20 ms frame. */
  peak: number;
}

/** A connected call whose audio is received by a socket on loopback. */
async function connectedCall() {
  const receiver = createSocket("udp4");
  await new Promise<void>((resolve) =>
    receiver.bind(0, "127.0.0.1", () => resolve()),
  );
  const frames: Frame[] = [];
  receiver.on("message", (data) => {
    const packet = parseRtpPacket({ data });
    if (!packet) return;
    const samples = decodeToLinear({ data: packet.payload, law: "ulaw" });
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    frames.push({ atMs: performance.now(), peak });
  });
  const rtp = await RtpSession.open({
    portRange: { min: 41_300, max: 41_500 },
    signalingAddress: "127.0.0.1",
  });
  rtp.configure({
    remote: { address: "127.0.0.1", port: receiver.address().port },
    law: "ulaw",
    audioPayloadType: 0,
  });
  rtp.start();
  const call = new ActiveSipCall({
    rtp,
    // Only what hang-up touches.
    call: { hangup: async () => {} } as Pick<SipCall, "hangup"> as SipCall,
    lease: {
      endpoint: { onClose: () => () => {} },
      release: async () => {},
    } as Pick<EndpointLease, "release"> as EndpointLease,
    maxCallMs: 60_000,
  });
  closers.push(() => {
    rtp.close();
    receiver.close();
  });
  const loud = () => frames.filter((frame) => frame.peak > 100);
  return { call, frames, loud };
}

const sound = await thinkingSoundPcm();

describe("thinking on a call", () => {
  it("starts after the delay, repeats, and fades out instead of being cut", async () => {
    const { call, frames, loud } = await connectedCall();
    const started = performance.now();
    const thinking = call.think({ sound, delayMs: 300 });
    await Bun.sleep(300 + THINKING_CYCLE_MS + 200);
    const first = loud()[0]!;
    expect(first.atMs - started).toBeGreaterThanOrEqual(290);
    expect(first.atMs - started).toBeLessThan(600);
    // It came round again after one cycle.
    expect(
      loud().some((frame) => frame.atMs - first.atMs > THINKING_CYCLE_MS - 100),
    ).toBe(true);
    const before = performance.now();
    await thinking.stop();
    // The fade, not the rest of the sound.
    expect(performance.now() - before).toBeGreaterThanOrEqual(THINKING_FADE_MS - 40);
    expect(performance.now() - before).toBeLessThan(THINKING_FADE_MS + 200);
    const after = frames.length;
    await Bun.sleep(200);
    expect(frames.slice(after + 1).every((frame) => frame.peak < 100)).toBe(
      true,
    );
    await call.hangup();
  });

  it("makes no sound when the answer is there before the delay ends", async () => {
    const { call, loud } = await connectedCall();
    const thinking = call.think({ sound, delayMs: 300 });
    await Bun.sleep(100);
    await thinking.stop();
    await Bun.sleep(400);
    expect(loud()).toHaveLength(0);
    await call.hangup();
  });

  it("plays a sound that has just started long enough not to be a blip", async () => {
    const { call } = await connectedCall();
    const thinking = call.think({ sound, delayMs: 0 });
    await Bun.sleep(40);
    await thinking.stop();
    expect(call.stats.promptFramesSent).toBeGreaterThanOrEqual(
      (THINKING_MIN_MS + THINKING_FADE_MS) / 20 - 2,
    );
    await call.hangup();
  });

  it("takes a key pressed while it finishes, without waiting it out", async () => {
    const { call } = await connectedCall();
    const thinking = call.think({ sound, delayMs: 0 });
    await Bun.sleep(40);
    const stopped = thinking.stop();
    call.pushDigit({ digit: "2" });
    await stopped;
    expect(thinking.pressed).toBe("2");
    expect(call.stats.promptFramesSent).toBeLessThan(
      (THINKING_MIN_MS + THINKING_FADE_MS) / 20,
    );
    await call.hangup();
  });

  it("ends at a key press, which is reported", async () => {
    const { call } = await connectedCall();
    const thinking = call.think({ sound, delayMs: 0 });
    await Bun.sleep(100);
    call.pushDigit({ digit: "1" });
    expect(await thinking.interrupted).toEqual({
      reason: "digits",
      digits: "1",
    });
    expect(thinking.pressed).toBe("1");
    await thinking.stop();
    await call.hangup();
  });

  it("ends at the hang-up", async () => {
    const { call } = await connectedCall();
    const thinking = call.think({ sound, delayMs: 0 });
    await Bun.sleep(50);
    call.remoteHangup();
    expect(await thinking.interrupted).toEqual({ reason: "hangup" });
    await thinking.stop();
  });
});

describe("the pause after the pick-up on a call", () => {
  it("starts talking after the minimum", async () => {
    const { call } = await connectedCall();
    const started = performance.now();
    await call.answerPause({ minMs: 300, maxMs: 900 });
    expect(performance.now() - started).toBeGreaterThanOrEqual(280);
    expect(performance.now() - started).toBeLessThan(600);
    await call.hangup();
  });

  it("ends at once at the hang-up", async () => {
    const { call } = await connectedCall();
    const started = performance.now();
    setTimeout(() => call.remoteHangup(), 50);
    await call.answerPause({ minMs: 3000, maxMs: 3000 });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("neither ends nor breaks at a key, which the next question discards", async () => {
    const { call } = await connectedCall();
    const started = performance.now();
    setTimeout(() => call.pushDigit({ digit: "1" }), 50);
    await call.answerPause({ minMs: 300, maxMs: 900 });
    expect(performance.now() - started).toBeGreaterThanOrEqual(280);
    expect(await call.gather({ timeoutMs: 50, maxDigits: 1 })).toEqual({
      reason: "timeout",
      digits: "",
    });
    await call.hangup();
  });
});

const nodes = createBuiltInFlowNodeTypeRegistry();
const graph: FlowGraph = {
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.listen",
      prompt: { en: "Say yes, press 1, or ask." },
      timeoutSeconds: 5,
      maxSeconds: 5,
      mode: "assistant",
      keys: ["1"],
      intents: [
        { id: "acknowledge", label: "Acknowledge", phrases: { en: ["yes"] } },
      ],
      maxRetries: 1,
    },
    { id: "ack", type: "voice.action", action: "acknowledge" },
  ],
  edges: [
    { from: { nodeId: "ask", port: "intent:acknowledge" }, to: "ack" },
    { from: { nodeId: "ask", port: "1" }, to: "ack" },
  ],
};

/** A call that hears one question, then whatever `after` says. */
async function run({
  answerAfterMs,
  during,
}: {
  answerAfterMs: number;
  during?: (call: ActiveSipCall) => void;
}) {
  const { call, loud } = await connectedCall();
  const flow = await compileCallFlow({
    flow: { id: "f", graph },
    locale: "en",
    variables: {},
    nodes,
  });
  const events: string[] = [];
  let listens = 0;
  const listen = async (): Promise<ListenResult> => {
    listens += 1;
    if (listens === 1) {
      return {
        reason: "speech",
        pcm: tonePcm({ ms: 100 }),
        endedBy: "silence",
        quietMs: 300,
      };
    }
    events.push(`listen ${listens}`);
    call.remoteHangup();
    return { reason: "hangup" };
  };
  const think = call.think.bind(call);
  Object.assign(call, { listen, think });
  const stt: SpeechTranscriber = {
    available: async () => true,
    transcribe: async () => {
      if (during) setTimeout(() => during(call), 100);
      return { text: "what is wrong", confidence: 0.9 };
    },
  };
  const assistant: CallResponder = {
    respond: async (): Promise<SpeechReply> => {
      await Bun.sleep(answerAfterMs);
      return { kind: "speak", text: "The check returns 503." };
    },
  };
  const spoken: string[] = [];
  const result = await runFlow({
    call,
    flow,
    nodes,
    locale: "en",
    answerPauseMs: 0,
    thinkingSound: sound,
    tts: wholeSynthesizer({
      synthesize: async ({ text }) => {
        spoken.push(text);
        return {
          audio: new Uint8Array(1600),
          format: "pcm_s16le_8k",
          durationMs: 100,
        };
      },
    }),
    speech: { stt, assistant },
    onInput: async ({ digits }) => {
      events.push(`digits ${digits}`);
    },
    onSpeech: async () => {
      events.push("speech");
    },
  });
  return { events, spoken, loud, result };
}

describe("runFlow while it thinks", () => {
  it("sounds until the answer is spoken, then listens again", async () => {
    const { events, spoken, loud } = await run({ answerAfterMs: 900 });
    expect(spoken).toContain("The check returns 503.");
    expect(loud().length).toBeGreaterThan(0);
    expect(events).toEqual(["speech", "listen 2"]);
  });

  it("makes no sound for an answer that takes under half a second", async () => {
    const { loud } = await run({ answerAfterMs: 450 });
    expect(loud()).toHaveLength(0);
  });

  it("is silent for an answer that is ready at once", async () => {
    const { loud } = await run({ answerAfterMs: 20 });
    expect(loud()).toHaveLength(0);
  });

  it("lets a key pressed meanwhile win over the answer", async () => {
    const { events, spoken, result } = await run({
      answerAfterMs: 2000,
      during: (call) => call.pushDigit({ digit: "1" }),
    });
    expect(events).toEqual(["digits 1"]);
    expect(spoken).not.toContain("The check returns 503.");
    expect(result.state.outcome).toBe("acknowledge");
  });

  it("stops at once when the callee hangs up meanwhile", async () => {
    const started = performance.now();
    const { events, result } = await run({
      answerAfterMs: 3000,
      during: (call) => call.remoteHangup(),
    });
    expect(performance.now() - started).toBeLessThan(2000);
    expect(events).toEqual([]);
    expect(result.stoppedBy).toBe("callee_hung_up");
  });
});
