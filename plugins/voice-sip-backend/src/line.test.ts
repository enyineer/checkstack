/**
 * A caller who goes on and one who speaks over the answer, on a real RTP
 * stream over loopback: the far end sends real audio into the running flow.
 */
import { createSocket } from "node:dgram";
import { afterEach, describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";
import type { FlowGraph } from "@checkstack/voice-common";
import { runFlow, type RunFlowArgs } from "./flow-runner";
import { ActiveSipCall } from "./outbound-call";
import { encodePcm16 } from "./rtp/g711";
import { buildRtpPacket } from "./rtp/packet";
import { RtpSession } from "./rtp/session";
import { tonePcm } from "./rtp/tone";
import type { SipCall } from "./sip/call";
import type { EndpointLease } from "./sip/endpoint-pool";

const closers: Array<() => void> = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/** A call whose far end sends quiet, and speech when told to. */
async function lineWithCaller() {
  const far = createSocket("udp4");
  await new Promise<void>((resolve) => far.bind(0, "127.0.0.1", resolve));
  const rtp = await RtpSession.open({
    portRange: { min: 41_900, max: 42_100 },
    signalingAddress: "127.0.0.1",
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
  const payloadOf = (level: number) =>
    encodePcm16({
      pcm: new Uint8Array(
        Int16Array.from({ length: 160 }, (_, i) => (i % 2 ? level : -level))
          .buffer,
      ),
      law: "ulaw",
    });
  const quiet = payloadOf(0);
  const loud = payloadOf(9000);
  let talkUntil = 0;
  let sequence = 0;
  const pacer = setInterval(() => {
    sequence++;
    far.send(
      buildRtpPacket({
        packet: {
          payloadType: 0,
          marker: false,
          sequenceNumber: sequence,
          timestamp: sequence * 160,
          ssrc: 7,
          payload: performance.now() < talkUntil ? loud : quiet,
        },
      }),
      rtp.localPort,
      "127.0.0.1",
    );
  }, 20);
  closers.push(() => {
    clearInterval(pacer);
    rtp.close();
    far.close();
  });
  const speak = ({ afterMs, ms }: { afterMs: number; ms: number }) =>
    setTimeout(() => (talkUntil = performance.now() + ms), afterMs);
  return { call, speak };
}

const graph: FlowGraph = {
  entryNodeId: "ask",
  nodes: [
    {
      id: "ask",
      type: "voice.listen",
      prompt: { de: "Was möchten Sie wissen?" },
      timeoutSeconds: 3,
      maxSeconds: 10,
      mode: "assistant",
      keys: ["1"],
      intents: [],
      maxRetries: 1,
    },
  ],
  edges: [],
};

describe("a caller on a real line", () => {
  it("goes on before the answer, then speaks over it", async () => {
    const { call, speak } = await lineWithCaller();
    const nodes = createBuiltInFlowNodeTypeRegistry();
    const flow = await compileCallFlow({
      flow: { id: "f", graph },
      locale: "de",
      variables: {},
      nodes,
    });
    const answer = "Jellyfin antwortet mit 503. Seit zwölf Uhr steigt es.";
    const transcripts = [
      "Was ist das Problem",
      "und seit wann",
      "stopp bitte warten Sie",
    ];
    const asked: Array<{ transcript: string; signal?: AbortSignal }> = [];
    const reported: Array<Parameters<NonNullable<RunFlowArgs["onSpeech"]>>[0]> =
      [];
    speak({ afterMs: 700, ms: 500 });
    const result = await runFlow({
      call,
      flow,
      nodes,
      locale: "de",
      answerPauseMs: 0,
      tts: wholeSynthesizer({
        synthesize: async ({ text }) => {
          // The answer is long enough to be spoken over.
          const ms = text === answer ? 3000 : 300;
          if (text === answer) speak({ afterMs: 800, ms: 800 });
          return {
            audio: tonePcm({ ms }),
            format: "pcm_s16le_8k",
            durationMs: ms,
          };
        },
      }),
      speech: {
        stt: {
          available: async () => true,
          transcribe: async () => ({
            text: transcripts.shift() ?? "",
            confidence: 0.9,
          }),
        },
        assistant: {
          respond: async ({ transcript, signal }) => {
            asked.push({ transcript, signal });
            if (asked.length === 1) speak({ afterMs: 300, ms: 600 });
            await Bun.sleep(asked.length === 1 ? 2500 : 100);
            return asked.length < 3
              ? { kind: "speak", text: answer }
              : undefined;
          },
        },
      },
      onInput: async () => {},
      onSpeech: async (args) => {
        reported.push(args);
      },
    });
    expect(asked.map((entry) => entry.transcript)).toEqual([
      "Was ist das Problem",
      "Was ist das Problem und seit wann",
      "stopp bitte warten Sie",
    ]);
    expect(asked[0]!.signal?.aborted).toBe(true);
    expect(reported[0]).toMatchObject({
      text: "Was ist das Problem und seit wann",
      matchText: "und seit wann",
      turn: { continued: 1, stoppedRequests: 1 },
    });
    expect(reported[1]).toMatchObject({
      text: "stopp bitte warten Sie",
      turn: { cutOff: { said: answer } },
    });
    expect(reported).toHaveLength(2);
    const interrupted = result.state.history?.find((entry) => entry.interrupted);
    expect(answer.startsWith(interrupted?.text ?? "x")).toBe(true);
    await call.hangup();
  }, 30_000);
});
