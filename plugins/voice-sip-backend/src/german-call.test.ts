/**
 * End to end over a SIP test trunk: a German call flow is dialed, its prompt is
 * spoken in German, the trunk answers "Ich kümmere mich darum" as real RTP
 * audio, and the flow acknowledges.
 *
 * By default the recognizer is scripted. With `WHISPER_MULTILINGUAL_MODEL_PATH`
 * (a multilingual ggml model) and `GERMAN_ANSWER_WAV` (16 kHz mono PCM of the
 * sentence) the answer is real speech, recognized by `whisper-cli`.
 */
import { afterAll, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  compileCallFlow,
  type SpeechTranscriber,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";
import {
  builtInFlowNodeTypeInfos,
  localizeNodeConfig,
  type FlowGraph,
  FlowGraphSchema,
} from "@checkstack/voice-common";
import { runFlow } from "./flow-runner";
import { dial } from "./outbound-call";
import { encodePcm16 } from "./rtp/g711";
import { EndpointPool } from "./sip/endpoint-pool";
import { tonePcm } from "./test-support/audio";
import { testConfig } from "./test-support/config";
import {
  answerSdp,
  startFakeTrunk,
  type FakeTrunk,
} from "./test-support/fake-trunk";

const MODEL = process.env.WHISPER_MULTILINGUAL_MODEL_PATH;
const ANSWER_WAV = process.env.GERMAN_ANSWER_WAV;
const REAL = Boolean(MODEL && ANSWER_WAV);
const ANSWER = "Ich kümmere mich darum";

const nodes = createBuiltInFlowNodeTypeRegistry();
const cleanups: Array<() => Promise<void> | void> = [];
afterAll(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** The German ask-and-acknowledge flow, built from the defaults a new German step starts with. */
function germanFlow(): FlowGraph {
  const listen = builtInFlowNodeTypeInfos().find(
    (info) => info.id === "voice.listen",
  )!;
  const config = localizeNodeConfig({
    config: listen.defaultConfig,
    language: "de",
  });
  return FlowGraphSchema.parse({
    entryNodeId: "ask",
    nodes: [
      {
        ...config,
        id: "ask",
        type: "voice.listen",
        prompt: { de: "Übernehmen Sie den Alarm?" },
      },
      {
        id: "ack",
        type: "voice.action",
        action: "acknowledge",
        confirm: { de: "Bestätigt. Vielen Dank." },
      },
      { id: "decline", type: "voice.action", action: "decline" },
    ],
    edges: [
      { from: { nodeId: "ask", port: "intent:acknowledge" }, to: "ack" },
      { from: { nodeId: "ask", port: "intent:decline" }, to: "decline" },
      { from: { nodeId: "ask", port: "1" }, to: "ack" },
      { from: { nodeId: "ask", port: "not-understood" }, to: "ask" },
    ],
  });
}

/** The spoken answer as 8 kHz PCM: the real recording, or a tone. */
function answerPcm(): Uint8Array {
  if (!REAL) return tonePcm({ ms: 700, amplitude: 8000 });
  const wav = readFileSync(ANSWER_WAV!);
  const data = wav.indexOf("data") + 8;
  const wide = new Int16Array(
    wav.buffer.slice(wav.byteOffset + data, wav.byteOffset + wav.length),
  );
  const narrow = new Int16Array(Math.floor(wide.length / 2));
  for (let i = 0; i < narrow.length; i++)
    narrow[i] = Math.round((wide[i * 2]! + wide[i * 2 + 1]!) / 2);
  return new Uint8Array(narrow.buffer);
}

/** `whisper-cli` on 8 kHz PCM, in the language of the call. */
async function recognize({
  pcm,
  locale,
}: {
  pcm: Uint8Array;
  locale: string;
}): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "german-call-"));
  try {
    const narrow = new Int16Array(pcm.slice().buffer);
    const wide = new Int16Array(narrow.length * 2);
    for (let i = 0; i < narrow.length; i++) {
      wide[i * 2] = narrow[i]!;
      wide[i * 2 + 1] = Math.round((narrow[i]! + (narrow[i + 1] ?? 0)) / 2);
    }
    const header = Buffer.alloc(44);
    header.write("RIFF", 0);
    header.writeUInt32LE(36 + wide.byteLength, 4);
    header.write("WAVEfmt ", 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(16_000, 24);
    header.writeUInt32LE(32_000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36);
    header.writeUInt32LE(wide.byteLength, 40);
    const file = join(dir, "answer.wav");
    writeFileSync(file, Buffer.concat([header, Buffer.from(wide.buffer)]));
    const child = Bun.spawn(
      ["whisper-cli", "-m", MODEL!, "-l", locale, "-nt", "-np", "-f", file],
      { stdout: "pipe", stderr: "ignore" },
    );
    return (await new Response(child.stdout).text()).trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The trunk says `pcm`, then stays quiet long enough to end the answer. */
async function speak({ trunk, pcm }: { trunk: FakeTrunk; pcm: Uint8Array }) {
  const voice = encodePcm16({ pcm, law: "ulaw" });
  const quiet = encodePcm16({
    pcm: tonePcm({ ms: 20, amplitude: 20 }),
    law: "ulaw",
  });
  const leading = 10;
  const total = leading + Math.ceil(voice.length / 160) + 70;
  for (let index = 0; index < total; index++) {
    const at = (index - leading) * 160;
    const frame = at >= 0 && at < voice.length ? voice.subarray(at, at + 160) : quiet;
    try {
      trunk.sendRtpPacket({
        packet: {
          payloadType: 0,
          marker: false,
          sequenceNumber: 100 + index,
          timestamp: (100 + index) * 160,
          payload: frame,
        },
      });
    } catch {
      return; // the trunk was stopped: the call is over
    }
    await Bun.sleep(20);
  }
}

describe("a German call over a SIP trunk", () => {
  it("speaks German, hears a spoken German answer and acknowledges", async () => {
    let trunk!: FakeTrunk;
    trunk = await startFakeTrunk({
      onRequest: ({ request, reply }) => {
        if (request.method === "INVITE") {
          reply({
            status: 200,
            headers: [
              { name: "contact", value: "<sip:trunk@127.0.0.1:5060>" },
              { name: "content-type", value: "application/sdp" },
            ],
            body: answerSdp({ rtpPort: trunk.rtpPort }),
          });
        } else if (request.method === "BYE") {
          reply({ status: 200 });
        }
      },
    });
    cleanups.push(() => trunk.stop());
    const pool = new EndpointPool({ t1Ms: 40, t2Ms: 160 });
    const dialed = await dial({
      config: testConfig({ port: trunk.sipPort }),
      to: "100",
      pool,
    });
    if (dialed.kind !== "answered") throw new Error(dialed.detail);

    const spoken: Array<{ text: string; locale: string }> = [];
    const heard: Array<{ locale: string; text: string; bytes: number }> = [];
    let answered = false;
    const stt: SpeechTranscriber = {
      available: async () => true,
      transcribe: async ({ audio, locale }) => {
        const text = REAL ? await recognize({ pcm: audio, locale }) : ANSWER;
        heard.push({ locale, text, bytes: audio.length });
        return { text, confidence: 0.9 };
      },
    };
    const call = dialed.call;
    const run = await runFlow({
      call: {
        get hasEnded() {
          return call.hasEnded;
        },
        say: (args) => call.say(args),
        pause: (args) => call.pause(args),
        answerPause: (args) => call.answerPause(args),
        gather: (args) => call.gather(args),
        hangup: () => call.hangup(),
        think: (args) => call.think(args),
        listen: (args) => {
          // The callee starts to answer once the call listens.
          if (!answered) {
            answered = true;
            setTimeout(() => void speak({ trunk, pcm: answerPcm() }), 200);
          }
          return call.listen(args);
        },
      },
      nodes,
      flow: await compileCallFlow({
        flow: { id: "german", graph: germanFlow() },
        nodes,
        locale: "de",
        variables: {},
      }),
      locale: "de",
      tts: wholeSynthesizer({
        synthesize: async ({ text, locale }) => {
          spoken.push({ text, locale });
          return {
            audio: tonePcm({ ms: 100 }),
            format: "pcm_s16le_8k",
            durationMs: 100,
          };
        },
      }),
      speech: { stt, assistant: { respond: async () => undefined } },
      answerPauseMs: 0,
      onInput: async () => {},
      onSpeech: async () => {},
    });

    expect(run.state.outcome).toBe("acknowledge");
    expect(heard).toHaveLength(1);
    expect(heard[0]?.locale).toBe("de");
    expect(heard[0]?.bytes).toBeGreaterThan(8000);
    expect(heard[0]?.text.toLowerCase()).toContain("ich kümmere mich darum");
    expect(spoken.every((sentence) => sentence.locale === "de")).toBe(true);
    expect(spoken.map((sentence) => sentence.text).join(" ")).toContain(
      "Übernehmen Sie den Alarm?",
    );
    expect(spoken.map((sentence) => sentence.text).join(" ")).toContain(
      "Bestätigt.",
    );
  }, 40_000);
});
