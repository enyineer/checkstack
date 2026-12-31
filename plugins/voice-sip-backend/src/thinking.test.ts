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
  sequence: number;
  timestamp: number;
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
    frames.push({
      atMs: performance.now(),
      sequence: packet.sequenceNumber,
      timestamp: packet.timestamp,
      peak,
    });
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

/** A phrase that no other audio of these tests is as loud as. */
function phrase({ ms }: { ms: number }): Uint8Array {
  const samples = new Int16Array(ms * 8);
  for (let index = 0; index < samples.length; index++)
    samples[index] = index % 8 < 4 ? 28_000 : -28_000;
  return new Uint8Array(samples.buffer);
}
const isPhrase = (frame: Frame) => frame.peak > 24_000;

/** Every packet follows the one before it: nothing jumped or played twice. */
function expectContinuous(frames: readonly Frame[]) {
  for (let index = 1; index < frames.length; index++) {
    const [before, frame] = [frames[index - 1]!, frames[index]!];
    expect((frame.sequence - before.sequence) & 0xff_ff).toBe(1);
  }
}

describe("a short phrase while thinking", () => {
  it("is heard once and in full between two stretches of the sound", async () => {
    const { call, frames } = await connectedCall();
    const thinking = call.think({ sound, delayMs: 0 });
    await Bun.sleep(600);
    expect(await thinking.interject({ pcm: phrase({ ms: 600 }) })).toBe(true);
    await Bun.sleep(400);
    await thinking.stop();
    const first = frames.findIndex((frame) => isPhrase(frame));
    const last = frames.findLastIndex((frame) => isPhrase(frame));
    expect(last - first + 1).toBe(600 / 20);
    expect(frames.filter((frame) => isPhrase(frame))).toHaveLength(600 / 20);
    // The pause, then the sound again.
    const after = frames.slice(last + 1);
    expect(after.slice(0, 8).every((frame) => frame.peak < 100)).toBe(true);
    expect(after.some((frame) => frame.peak > 100)).toBe(true);
    expectContinuous(frames);
    await call.hangup();
  });

  it("is not cut off by the reply, which follows it after a pause", async () => {
    const { call, frames } = await connectedCall();
    const thinking = call.think({ delayMs: 0 });
    const said = thinking.interject({ pcm: phrase({ ms: 500 }) });
    await Bun.sleep(100);
    const asked = performance.now();
    await thinking.stop();
    expect(performance.now() - asked).toBeGreaterThanOrEqual(500 - 100 + 250 - 40);
    expect(await said).toBe(true);
    await call.say({ pcm: tonePcm({ ms: 200 }) });
    await Bun.sleep(50);
    expect(frames.filter((frame) => isPhrase(frame))).toHaveLength(500 / 20);
    const last = frames.findLastIndex((frame) => isPhrase(frame));
    const reply = frames.findIndex(
      (frame, index) => index > last && frame.peak > 100,
    );
    expect((reply - last - 1) * 20).toBeGreaterThanOrEqual(220);
    expect((reply - last - 1) * 20).toBeLessThan(450);
    expectContinuous(frames);
    await call.hangup();
  });

  it("is not started once the reply is there", async () => {
    const { call, frames } = await connectedCall();
    const thinking = call.think({ sound, delayMs: 0 });
    await Bun.sleep(500);
    const said = thinking.interject({ pcm: phrase({ ms: 400 }) });
    const stopped = thinking.stop();
    expect(await said).toBe(false);
    await stopped;
    await Bun.sleep(100);
    expect(frames.some((frame) => isPhrase(frame))).toBe(false);
    await call.hangup();
  });

  it("is cut at once by a key", async () => {
    const { call, frames } = await connectedCall();
    const thinking = call.think({ sound, delayMs: 2000 });
    const said = thinking.interject({ pcm: phrase({ ms: 1500 }) });
    await Bun.sleep(200);
    const pressed = performance.now();
    call.pushDigit({ digit: "1" });
    expect(await said).toBe(false);
    await thinking.stop();
    expect(performance.now() - pressed).toBeLessThan(150);
    await Bun.sleep(100);
    expect(frames.filter((frame) => isPhrase(frame)).length).toBeLessThan(20);
    expect(thinking.pressed).toBe("1");
    await call.hangup();
  });

  it("ends at the hang-up", async () => {
    const { call } = await connectedCall();
    const thinking = call.think({ sound, delayMs: 2000 });
    const started = performance.now();
    const said = thinking.interject({ pcm: phrase({ ms: 1500 }) });
    setTimeout(() => call.remoteHangup(), 100);
    expect(await said).toBe(false);
    expect(await thinking.interrupted).toEqual({ reason: "hangup" });
    await thinking.stop();
    expect(performance.now() - started).toBeLessThan(600);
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
  fillers = false,
  quiet = false,
  heard = "what is wrong",
  recognitionMs = 0,
}: {
  answerAfterMs: number;
  during?: (call: ActiveSipCall) => void;
  fillers?: boolean;
  /** The thinking sound is off. */
  quiet?: boolean;
  heard?: string;
  recognitionMs?: number;
}) {
  const { call, loud, frames } = await connectedCall();
  const clip = (text: string) => ({
    text,
    audio: {
      audio: phrase({ ms: 800 }),
      format: "pcm_s16le_8k" as const,
      durationMs: 800,
    },
  });
  /** When things happened, on the clock of the frames. */
  const at = { heard: 0, answer: 0 };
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
      at.heard = performance.now();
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
      await Bun.sleep(recognitionMs);
      return { text: heard, confidence: 0.9 };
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
    thinkingSound: quiet ? undefined : sound,
    ...(fillers
      ? {
          fillers: {
            callId: "c",
            phrases: {
              first: [clip("one"), clip("two")],
              longer: [clip("three"), clip("four")],
            },
          },
        }
      : {}),
    tts: wholeSynthesizer({
      synthesize: async ({ text }) => {
        spoken.push(text);
        if (text.includes("503")) at.answer = performance.now();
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
  /** The stretches of phrase frames, as [first, length]. */
  const phrases: Array<{ atMs: number; frames: number }> = [];
  for (const [index, frame] of frames.entries()) {
    if (!isPhrase(frame)) continue;
    const before = frames[index - 1];
    if (before && isPhrase(before)) phrases.at(-1)!.frames += 1;
    else phrases.push({ atMs: frame.atMs, frames: 1 });
  }
  return { events, spoken, loud, result, frames, phrases, at };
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

  it("says no phrase for a reply that comes quickly", async () => {
    const { phrases } = await run({ answerAfterMs: 400, fillers: true });
    expect(phrases).toEqual([]);
  });

  it("says one phrase 1.8 s after the caller stopped, then sounds until the answer", async () => {
    const { phrases, frames, at, spoken } = await run({
      answerAfterMs: 3600,
      fillers: true,
    });
    expect(phrases).toHaveLength(1);
    expect(phrases[0]!.frames).toBe(800 / 20);
    // The recording ended 300 ms after the last word.
    expect(phrases[0]!.atMs - at.heard).toBeGreaterThan(1300);
    expect(phrases[0]!.atMs - at.heard).toBeLessThan(1900);
    const soundAfter = frames.filter(
      (frame) =>
        frame.atMs > phrases[0]!.atMs + 800 &&
        frame.peak > 100 &&
        !isPhrase(frame),
    );
    expect(soundAfter.length).toBeGreaterThan(10);
    expect(spoken).toContain("The check returns 503.");
    expectContinuous(frames);
  });

  it("finishes the phrase when the reply arrives during it", async () => {
    const { phrases, spoken } = await run({
      answerAfterMs: 1900,
      fillers: true,
    });
    expect(phrases).toEqual([expect.objectContaining({ frames: 800 / 20 })]);
    expect(spoken).toContain("The check returns 503.");
  });

  it("says the phrase with the sound off, too", async () => {
    const { phrases, loud } = await run({
      answerAfterMs: 2500,
      fillers: true,
      quiet: true,
    });
    expect(phrases).toHaveLength(1);
    expect(loud().every((frame) => isPhrase(frame))).toBe(true);
  });

  it("says no phrase while only the words are recognized, or for a phrase of the step", async () => {
    const { phrases, result } = await run({
      answerAfterMs: 0,
      recognitionMs: 2000,
      heard: "yes",
      fillers: true,
    });
    expect(phrases).toEqual([]);
    expect(result.state.outcome).toBe("acknowledge");
  });

  it("says a second, longer phrase for a very long wait, and no third", async () => {
    const { phrases } = await run({ answerAfterMs: 11_000, fillers: true });
    expect(phrases.map((entry) => entry.frames)).toEqual([40, 40]);
    expect(phrases[1]!.atMs - phrases[0]!.atMs).toBeGreaterThan(6500);
  }, 20_000);

  it("lets a key pressed during a phrase win at once", async () => {
    const { events, spoken, phrases } = await run({
      answerAfterMs: 5000,
      fillers: true,
      during: (call) => setTimeout(() => call.pushDigit({ digit: "1" }), 1700),
    });
    expect(events).toEqual(["digits 1"]);
    expect(spoken).not.toContain("The check returns 503.");
    expect(phrases[0]!.frames).toBeLessThan(30);
  });

  it("ends at once when the callee hangs up during a phrase", async () => {
    const { events, result } = await run({
      answerAfterMs: 5000,
      fillers: true,
      during: (call) => setTimeout(() => call.remoteHangup(), 1700),
    });
    expect(events).toEqual([]);
    expect(result.stoppedBy).toBe("callee_hung_up");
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
