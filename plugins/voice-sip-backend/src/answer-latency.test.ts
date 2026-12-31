/** How long the callee hears nothing, with a synthesizer as slow as a CPU voice. */
import { afterEach, describe, expect, it } from "bun:test";
import {
  compileCallFlow,
  createCallSpeech,
  createPreparationQueue,
  noCallResponder,
  noSpeechTranscriber,
  type TtsSynthesizer,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import { assertSpeaksAfterPickup } from "@checkstack/voice-backend-api/testing";
import { ANSWER_PAUSE_MS } from "./flow-runner";
import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";
import { createSipVoiceProvider } from "./provider";
import { EndpointPool } from "./sip/endpoint-pool";
import { tonePcm } from "./rtp/tone";
import { testConfig } from "./test-support/config";
import {
  answerSdp,
  startFakeTrunk,
  type FakeTrunk,
} from "./test-support/fake-trunk";

const nodes = createBuiltInFlowNodeTypeRegistry();
const flow = await compileCallFlow({
  nodes,
  locale: "en",
  variables: { "system.name": "db-1" },
  flow: {
    id: "default",
    graph: {
      entryNodeId: "alert",
      nodes: [
        {
          id: "alert",
          type: "voice.keypress",
          prompt: { en: "Alert on {{system.name}}. Press 1 to acknowledge." },
          keys: ["1"],
          timeoutSeconds: 3,
          maxRetries: 0,
        },
        {
          id: "ack",
          type: "voice.action",
          action: "acknowledge",
          confirm: { en: "Thanks." },
        },
      ],
      edges: [{ from: { nodeId: "alert", port: "1" }, to: "ack" }],
    },
  },
});

let trunk: FakeTrunk | undefined;
afterEach(async () => {
  await trunk?.stop();
  trunk = undefined;
});

async function until(check: () => boolean, ms = 8000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("condition not met in time");
    await Bun.sleep(5);
  }
}

/** Every sentence takes `synthesisMs`; the fixed opening line is a ready clip. */
const slowVoice = ({ synthesisMs }: { synthesisMs: number }): TtsSynthesizer =>
  wholeSynthesizer({
    synthesize: async ({ text }) => {
      if (!text.startsWith("This is Checkstack"))
        await Bun.sleep(synthesisMs);
      return {
        audio: tonePcm({ ms: 600 }),
        format: "pcm_s16le_8k",
        durationMs: 600,
      };
    },
  });

async function measure({
  ringMs,
  synthesisMs,
  openingPlayed,
}: {
  ringMs: number;
  synthesisMs: number;
  openingPlayed: boolean;
}) {
  let invitedAt = 0;
  let answeredAt = 0;
  const active: FakeTrunk = await startFakeTrunk({
    onRequest: ({ request, reply }) => {
      if (request.method !== "INVITE") return reply({ status: 200 });
      if (invitedAt !== 0) return;
      invitedAt = performance.now();
      reply({ status: 180 });
      setTimeout(() => {
        answeredAt = performance.now();
        reply({
          status: 200,
          headers: [
            { name: "contact", value: "<sip:trunk@127.0.0.1>" },
            { name: "content-type", value: "application/sdp" },
          ],
          body: answerSdp({ rtpPort: active.rtpPort }),
        });
      }, ringMs);
    },
  });
  trunk = active;

  const createdAt = performance.now();
  const tts = createCallSpeech({
    tts: slowVoice({ synthesisMs }),
    flow,
    nodes,
    locale: "en",
    queue: createPreparationQueue({ limit: 1 }),
  });
  const placing = createSipVoiceProvider({
    pool: new EndpointPool({ t1Ms: 40, t2Ms: 160 }),
  }).placeCall({
    config: testConfig({ port: active.sipPort }),
    request: {
      callId: `latency-${ringMs}`,
      to: "+4915112345678",
      locale: "en",
      flow,
      variables: {},
    },
    onEvent: async () => {},
    tts,
    stt: noSpeechTranscriber,
    assistant: noCallResponder,
    flowNodes: nodes,
  });

  // Silence is sent as a stream too: count the packets that carry sound.
  const audible = () =>
    active.rtp.filter((packet) => packet.payload.some((byte) => byte !== 0xff))
      .length;
  await until(() => audible() > 0);
  const silenceMs = performance.now() - answeredAt;
  // Let the question finish, then press the key and time the confirmation.
  let seen = 0;
  let quietSince = performance.now();
  await until(() => {
    if (audible() !== seen) {
      seen = audible();
      quietSince = performance.now();
    }
    // The opening line and the question are 30 frames each.
    const wanted = openingPlayed ? 60 : 30;
    return seen >= wanted - 2 && performance.now() - quietSince > 300;
  });
  const before = audible();
  const pressedAt = performance.now();
  await active.sendDigit({ digit: "1" });
  await until(() => audible() > before);
  const confirmationMs = performance.now() - pressedAt;
  await placing;
  return { dialMs: invitedAt - createdAt, silenceMs, confirmationMs };
}

describe("silence on a SIP call with a slow voice", () => {
  it("speaks after the answer pause when the phone rang longer than synthesis takes", async () => {
    const times = await measure({
      ringMs: 1500,
      synthesisMs: 1000,
      openingPlayed: false,
    });
    console.info("rang 1.5 s, synthesis 1 s (ms)", times);
    expect(times.dialMs).toBeLessThan(500);
    // The pause after the pick-up, and no waiting for speech beyond it.
    expect(times.silenceMs).toBeGreaterThanOrEqual(ANSWER_PAUSE_MS - 50);
    expect(times.silenceMs).toBeLessThan(ANSWER_PAUSE_MS + 600);
    expect(times.confirmationMs).toBeLessThan(600);
  }, 15_000);

  it("plays the opening line right after the pause when synthesis is not done at pickup", async () => {
    const times = await measure({
      ringMs: 100,
      synthesisMs: 5000,
      openingPlayed: true,
    });
    console.info("rang 0.1 s, synthesis 5 s (ms)", times);
    expect(times.dialMs).toBeLessThan(500);
    // The pause after the pick-up, and no waiting for speech beyond it.
    expect(times.silenceMs).toBeGreaterThanOrEqual(ANSWER_PAUSE_MS - 50);
    expect(times.silenceMs).toBeLessThan(ANSWER_PAUSE_MS + 600);
    // No bound on the confirmation: its synthesis only starts when the
    // question is done, so as not to slow the question down.
  }, 30_000);
});

describe("the voice provider test kit", () => {
  it("hears the SIP provider within two seconds of pickup", async () => {
    let answered = () => {};
    let sound = () => {};
    const active: FakeTrunk = await startFakeTrunk({
      onRequest: ({ request, reply }) => {
        if (request.method !== "INVITE") return reply({ status: 200 });
        answered();
        reply({
          status: 200,
          headers: [
            { name: "contact", value: "<sip:trunk@127.0.0.1>" },
            { name: "content-type", value: "application/sdp" },
          ],
          body: answerSdp({ rtpPort: active.rtpPort }),
        });
      },
    });
    trunk = active;
    await assertSpeaksAfterPickup({
      call: async ({ request, tts, flowNodes, pickedUp, heard }) => {
        answered = pickedUp;
        sound = () => {
          if (
            active.rtp.some((packet) =>
              packet.payload.some((byte) => byte !== 0xff),
            )
          )
            heard();
        };
        const watch = setInterval(() => sound(), 10);
        try {
          await createSipVoiceProvider({
            pool: new EndpointPool({ t1Ms: 40, t2Ms: 160 }),
          }).placeCall({
            config: testConfig({ port: active.sipPort }),
            request,
            onEvent: async () => {},
            tts,
            stt: noSpeechTranscriber,
            assistant: noCallResponder,
            flowNodes,
          });
        } finally {
          clearInterval(watch);
        }
      },
    });
  }, 30_000);
});
