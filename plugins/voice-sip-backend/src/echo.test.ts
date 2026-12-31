/**
 * A speakerphone hands the call's own words back to it. On a real RTP stream
 * over loopback the far end here returns everything it receives, quieter and
 * later, and the recognition understands every word of it (the worst case).
 * The call must never interrupt, answer or acknowledge itself: the prompt
 * asks for the very phrase that acknowledges.
 */
import { createSocket } from "node:dgram";
import { afterEach, describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";
import type { FlowGraph } from "@checkstack/voice-common";
import { runFlow } from "./flow-runner";
import { ActiveSipCall } from "./outbound-call";
import { decodeToLinear, encodePcm16 } from "./rtp/g711";
import { buildRtpPacket, parseRtpPacket } from "./rtp/packet";
import { RtpSession } from "./rtp/session";
import { tonePcm } from "./rtp/tone";
import type { SipCall } from "./sip/call";
import type { EndpointLease } from "./sip/endpoint-pool";

const closers: Array<() => void> = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

const PROMPT = "Sagen Sie, dass Sie sich darum kümmern.";

async function echoingCall({
  attenuationDb,
  delayMs,
}: {
  attenuationDb: number;
  delayMs: number;
}) {
  const far = createSocket("udp4");
  await new Promise<void>((resolve) => far.bind(0, "127.0.0.1", resolve));
  const rtp = await RtpSession.open({
    portRange: { min: 41_600, max: 41_800 },
    signalingAddress: "127.0.0.1",
  });
  const gain = 10 ** (attenuationDb / 20);
  const timers = new Set<ReturnType<typeof setTimeout>>();
  far.on("message", (data) => {
    const packet = parseRtpPacket({ data });
    if (!packet) return;
    const samples = decodeToLinear({ data: packet.payload, law: "ulaw" });
    const back = Int16Array.from(samples, (sample) =>
      Math.round(sample * gain),
    );
    const payload = encodePcm16({
      pcm: new Uint8Array(back.buffer),
      law: "ulaw",
    });
    const timer = setTimeout(() => {
      timers.delete(timer);
      far.send(
        buildRtpPacket({ packet: { ...packet, payload } }),
        rtp.localPort,
        "127.0.0.1",
      );
    }, delayMs);
    timers.add(timer);
  });
  rtp.configure({
    remote: { address: "127.0.0.1", port: far.address().port },
    law: "ulaw",
    audioPayloadType: 0,
  });
  rtp.start();
  const call = new ActiveSipCall({
    rtp,
    call: { hangup: async () => {} } as Pick<SipCall, "hangup"> as SipCall,
    lease: {
      endpoint: { onClose: () => () => {} },
      release: async () => {},
    } as Pick<EndpointLease, "release"> as EndpointLease,
    maxCallMs: 60_000,
  });
  closers.push(() => {
    for (const timer of timers) clearTimeout(timer);
    rtp.close();
    far.close();
  });
  return call;
}

const graph: FlowGraph = {
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.listen",
      prompt: { de: PROMPT },
      timeoutSeconds: 3,
      maxSeconds: 10,
      mode: "assistant",
      keys: ["1"],
      intents: [
        {
          id: "acknowledge",
          label: "Acknowledge",
          phrases: { de: ["darum kümmern", "kümmern"] },
        },
      ],
      maxRetries: 0,
    },
    { id: "ack", type: "voice.action", action: "acknowledge" },
  ],
  edges: [
    { from: { nodeId: "ask", port: "intent:acknowledge" }, to: "ack" },
    { from: { nodeId: "ask", port: "1" }, to: "ack" },
  ],
};

describe("a line that echoes the call", () => {
  const cases = [-10, -20, -30].flatMap((attenuationDb) =>
    [100, 400].map((delayMs) => ({ attenuationDb, delayMs })),
  );
  for (const bargeIn of [true, false]) {
    for (const { attenuationDb, delayMs } of cases) {
      it(`never acts on itself (${attenuationDb} dB, ${delayMs} ms, interrupting ${bargeIn ? "on" : "off"})`, async () => {
        const call = await echoingCall({ attenuationDb, delayMs });
        const nodes = createBuiltInFlowNodeTypeRegistry();
        const flow = await compileCallFlow({
          flow: { id: "f", graph },
          locale: "de",
          variables: {},
          nodes,
        });
        const reported: string[] = [];
        const asked: string[] = [];
        const result = await runFlow({
          call,
          flow,
          nodes,
          locale: "de",
          answerPauseMs: 0,
          bargeIn,
          tts: wholeSynthesizer({
            synthesize: async () => ({
              audio: tonePcm({ ms: 1500 }),
              format: "pcm_s16le_8k",
              durationMs: 1500,
            }),
          }),
          speech: {
            stt: {
              available: async () => true,
              transcribe: async () => ({ text: PROMPT, confidence: 1 }),
            },
            assistant: {
              respond: async ({ transcript }) => {
                asked.push(transcript);
                return { kind: "intent", intent: "acknowledge" };
              },
            },
          },
          onInput: async () => {},
          onSpeech: async ({ text }) => {
            reported.push(text);
          },
        });
        expect(reported).toEqual([]);
        expect(asked).toEqual([]);
        expect(result.state.outcome).not.toBe("acknowledge");
        await call.hangup();
      }, 20_000);
    }
  }
});

describe("a line without an echo", () => {
  it("takes a quick answer that repeats the question's own words", async () => {
    // What comes back here arrives only after the whole question: a person who
    // answers 200 ms later, not an echo.
    const call = await echoingCall({ attenuationDb: -10, delayMs: 1700 });
    const nodes = createBuiltInFlowNodeTypeRegistry();
    const flow = await compileCallFlow({
      flow: { id: "f", graph },
      locale: "de",
      variables: {},
      nodes,
    });
    const reported: string[] = [];
    const result = await runFlow({
      call,
      flow,
      nodes,
      locale: "de",
      answerPauseMs: 0,
      actionQuietMs: 0,
      tts: wholeSynthesizer({
        synthesize: async () => ({
          audio: tonePcm({ ms: 1500 }),
          format: "pcm_s16le_8k",
          durationMs: 1500,
        }),
      }),
      speech: {
        stt: {
          available: async () => true,
          transcribe: async () => ({ text: "darum kümmern", confidence: 1 }),
        },
        assistant: { respond: async () => undefined },
      },
      onInput: async () => {},
      onSpeech: async ({ text }) => {
        reported.push(text);
      },
    });
    expect(reported).toEqual(["darum kümmern"]);
    expect(result.state.outcome).toBe("acknowledge");
    await call.hangup();
  }, 20_000);
});
