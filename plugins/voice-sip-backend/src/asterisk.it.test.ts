import { beforeAll, describe, expect, it } from "bun:test";
import {
  describeItService,
  itServices,
  waitFor,
} from "@checkstack/test-utils-backend";
import {
  bytesToPcm16,
  compileCallFlow as compileFlow,
  interpretCall,
  noCallResponder,
  noSpeechTranscriber,
  type CallResponder,
  type SpeechTranscriber,
  type TtsSynthesizer,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import {
  initialInterpreterState,
  type CompiledCallFlow,
  type FlowGraph,
  type CallEvent,
} from "@checkstack/voice-common";
import { sipConfigSchema, type SipConfig } from "./config";
import { createSipVoiceProvider } from "./provider";
import { dial, type ActiveSipCall, type DialResult } from "./outbound-call";
import { EndpointPool } from "./sip/endpoint-pool";
import { tonePcm } from "./test-support/audio";

import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const compileCallFlow = (
  args: Omit<Parameters<typeof compileFlow>[0], "nodes">,
) => compileFlow({ ...args, nodes });

// Real Asterisk 24 (PJSIP) from docker-compose-it.yml. The dialed number picks
// the scenario (test-fixtures/it/asterisk/extensions.conf):
//   rcd* answer, record, press "1" after 2 s    ply* answer, record, hang up after 3 s
//   hld* answer and hold                        bsy* 486 Busy Here
//   slp* ring forever                           alice = digest auth, bob = open, carol = SIP INFO DTMF
//
// What it proves against a real SIP stack: INVITE/100/180/200/ACK, MD5 digest,
// RFC 4733 DTMF decode, G.711 audio actually arriving (Asterisk records it and
// ARI serves the file), BYE both ways, CANCEL (no leaked channel), 486 -> busy,
// TCP transport, REGISTER with digest.

const asterisk = itServices.asterisk;

function config({
  user = "bob",
  password,
  overrides = {},
}: {
  user?: "alice" | "bob" | "carol";
  password?: string;
  overrides?: Partial<SipConfig>;
}): SipConfig {
  return {
    ...sipConfigSchema.parse({
      host: asterisk.host,
      port: asterisk.port,
      fromNumber: user,
      publicAddress: "127.0.0.1",
      rtpPortMin: 31_100,
      rtpPortMax: 31_198,
      ...(password === undefined ? {} : { username: user, password }),
    }),
    ...overrides,
  };
}

let counter = Math.floor(Date.now() / 1000) % 1_000_000;
function target({ prefix }: { prefix: string }) {
  counter += 1;
  return `${prefix}${counter}`;
}

const auth = () =>
  `Basic ${btoa(`${asterisk.ariUser}:${asterisk.ariPassword}`)}`;

async function activeChannels(): Promise<string[]> {
  const response = await fetch(`${asterisk.ariUrl}/ari/channels`, {
    headers: { authorization: auth() },
  });
  const channels = (await response.json()) as Array<{
    dialplan?: { exten?: string };
  }>;
  return channels.map((channel) => channel.dialplan?.exten ?? "?");
}

/** Download a MixMonitor recording through ARI and measure how much of it is audible. */
async function audibleSeconds({ name }: { name: string }): Promise<number> {
  const wav = await waitFor<Promise<Uint8Array | undefined>>({
    description: `recording ${name}`,
    timeoutMs: 15_000,
    intervalMs: 300,
    check: async () => {
      const response = await fetch(
        `${asterisk.ariUrl}/ari/recordings/stored/${name}/file`,
        {
          headers: { authorization: auth() },
        },
      );
      if (response.status !== 200) return undefined;
      const bytes = new Uint8Array(await response.arrayBuffer());
      return bytes.length > 100 ? bytes : undefined;
    },
  });
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let offset = 12;
  let dataStart = -1;
  while (offset + 8 <= wav.length) {
    const id = String.fromCodePoint(...wav.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    if (id === "data") {
      dataStart = offset + 8;
      break;
    }
    offset += 8 + size;
  }
  expect(dataStart).toBeGreaterThan(0);
  const samples = new Int16Array(
    wav.buffer.slice(
      wav.byteOffset + dataStart,
      wav.byteOffset + (wav.length - ((wav.length - dataStart) % 2)),
    ),
  );
  let loudFrames = 0;
  for (let start = 0; start + 160 <= samples.length; start += 160) {
    let sum = 0;
    for (let index = start; index < start + 160; index++)
      sum += samples[index] * samples[index];
    if (Math.sqrt(sum / 160) > 1000) loudFrames++;
  }
  return loudFrames * 0.02;
}

function answered(result: DialResult): ActiveSipCall {
  if (result.kind !== "answered")
    throw new Error(
      `expected an answered call, got ${result.kind}: ${result.detail}`,
    );
  return result.call;
}

describeItService("asterisk", "SIP provider against Asterisk", () => {
  it("answers, receives our prompt, decodes RFC 4733 '1' (barge-in) and hangs up", async () => {
    const to = target({ prefix: "rcd" });
    const pool = new EndpointPool();
    let rang = 0;
    const call = answered(
      await dial({ config: config({}), to, pool, onRinging: () => rang++ }),
    );
    try {
      expect(call.dtmfNegotiated).toBe(true);
      const startedAt = Date.now();
      const result = await call.gather({
        promptPcm: tonePcm({ ms: 6000 }),
        timeoutMs: 5000,
        maxDigits: 1,
      });
      expect(result).toEqual({ reason: "digits", digits: "1" });
      // The key press cut the 6 s prompt short (Asterisk presses after ~2 s).
      expect(Date.now() - startedAt).toBeLessThan(4000);
      expect(call.stats.dtmfPacketsReceived).toBeGreaterThan(0);
      expect(call.stats.packetsReceived).toBeGreaterThan(0);
    } finally {
      await call.hangup();
    }
    expect(await call.ended).toBe("local_hangup");
    // The far end really heard the prompt: audible audio in its recording.
    const heard = await audibleSeconds({ name: to });
    expect(heard).toBeGreaterThan(0.5);
    expect(heard).toBeLessThan(4);
    expect(pool.size).toBe(0);
  }, 40_000);

  it("plays a full prompt to completion and sees the trunk's BYE", async () => {
    const to = target({ prefix: "ply" });
    const call = answered(
      await dial({ config: config({}), to, pool: new EndpointPool() }),
    );
    expect(await call.say({ pcm: tonePcm({ ms: 1500 }) })).toBe("completed");
    expect(await call.ended).toBe("remote_hangup");
    await call.hangup();
    expect(await audibleSeconds({ name: to })).toBeGreaterThan(1.3);
  }, 40_000);

  it("hangs up an answered call with BYE and leaves no channel behind", async () => {
    const to = target({ prefix: "hld" });
    const call = answered(
      await dial({ config: config({}), to, pool: new EndpointPool() }),
    );
    await waitFor({
      description: "channel up",
      check: async () => (await activeChannels()).includes(to),
      timeoutMs: 5000,
    });
    await call.hangup();
    await waitFor({
      description: "channel gone after BYE",
      check: async () => !(await activeChannels()).includes(to),
      timeoutMs: 8000,
    });
  }, 40_000);

  it("authenticates with MD5 digest and rejects a wrong password", async () => {
    const good = answered(
      await dial({
        config: config({ user: "alice", password: "alice-pass" }),
        to: target({ prefix: "hld" }),
        pool: new EndpointPool(),
      }),
    );
    await good.hangup();
    const bad = await dial({
      config: config({ user: "alice", password: "wrong-password" }),
      to: target({ prefix: "hld" }),
      pool: new EndpointPool(),
    });
    expect(bad.kind).toBe("failed");
    expect((bad as { detail: string }).detail).toMatch(
      /authenticat|rejected|403|401/i,
    );
    const none = await dial({
      config: config({ user: "alice" }),
      to: target({ prefix: "hld" }),
      pool: new EndpointPool(),
    });
    expect(none.kind).toBe("failed");
    expect((none as { detail: string }).detail).toContain(
      "no username and password",
    );
  }, 40_000);

  it("maps 486 Busy Here to busy", async () => {
    const result = await dial({
      config: config({}),
      to: target({ prefix: "bsy" }),
      pool: new EndpointPool(),
    });
    expect(result.kind).toBe("busy");
  }, 20_000);

  it("sends CANCEL when nobody answers: no_answer, and Asterisk drops the channel", async () => {
    const to = target({ prefix: "slp" });
    const startedAt = Date.now();
    let rang = 0;
    const result = await dial({
      config: config({ overrides: { ringTimeoutSeconds: 2 } }),
      to,
      pool: new EndpointPool(),
      onRinging: () => rang++,
    });
    expect(result.kind).toBe("no_answer");
    expect(rang).toBe(1);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1900);
    expect(Date.now() - startedAt).toBeLessThan(8000);
    // Asterisk's Wait(60) would keep the channel for a minute unless it saw the CANCEL.
    await waitFor({
      description: "ringing channel torn down by CANCEL",
      check: async () => !(await activeChannels()).includes(to),
      timeoutMs: 5000,
    });
  }, 30_000);

  it("works over TCP", async () => {
    const to = target({ prefix: "rcd" });
    const call = answered(
      await dial({
        config: config({ overrides: { transport: "tcp" } }),
        to,
        pool: new EndpointPool(),
      }),
    );
    const result = await call.gather({
      promptPcm: tonePcm({ ms: 4000 }),
      timeoutMs: 4000,
      maxDigits: 1,
    });
    expect(result).toEqual({ reason: "digits", digits: "1" });
    await call.hangup();
  }, 30_000);

  it("receives digits sent as SIP INFO when the trunk uses dtmf_mode=info", async () => {
    const to = target({ prefix: "rcd" });
    const call = answered(
      await dial({
        config: config({ user: "carol" }),
        to,
        pool: new EndpointPool(),
      }),
    );
    const result = await call.gather({
      promptPcm: tonePcm({ ms: 4000 }),
      timeoutMs: 4000,
      maxDigits: 1,
    });
    expect(result).toEqual({ reason: "digits", digits: "1" });
    await call.hangup();
  }, 30_000);

  describe("registration", () => {
    it("REGISTERs with digest, places the call and unregisters afterwards", async () => {
      const pool = new EndpointPool();
      const call = answered(
        await dial({
          config: config({
            user: "alice",
            password: "alice-pass",
            overrides: { register: true },
          }),
          to: target({ prefix: "hld" }),
          pool,
        }),
      );
      await call.hangup();
      expect(pool.size).toBe(0);
    }, 30_000);

    it("reports a rejected registration as a failed call with the reason", async () => {
      const result = await dial({
        config: config({
          user: "alice",
          password: "nope",
          overrides: { register: true },
        }),
        to: target({ prefix: "hld" }),
        pool: new EndpointPool(),
      });
      expect(result.kind).toBe("failed");
      expect((result as { detail: string }).detail).toContain(
        "rejected the sign-in",
      );
    }, 30_000);
  });
});

describeItService(
  "asterisk",
  "SIP VoiceProvider adapter against Asterisk",
  () => {
    // A long tone as the "spoken" prompt: Asterisk presses 1 after about a second.
    const tts: TtsSynthesizer = wholeSynthesizer({
      synthesize: async () => ({
        audio: tonePcm({ ms: 5000 }),
        format: "pcm_s16le_8k",
        durationMs: 5000,
      }),
    });
    let flow!: CompiledCallFlow;
    beforeAll(async () => {
      flow = await compileCallFlow({
        flow: {
          id: "default",
          graph: {
            entryNodeId: "alert",
            nodes: [
              {
                id: "alert",
                type: "voice.keypress",
                prompt: {
                  en: "Checkstack alert: {{problem.title}} on {{system.name}}. Press 1 to acknowledge, press 2 to decline, press 9 to repeat.",
                },
                keys: ["1", "2", "9"],
                timeoutSeconds: 8,
                maxRetries: 2,
              },
              {
                id: "ack",
                type: "voice.action",
                action: "acknowledge",
                confirm: { en: "Acknowledged. Thank you." },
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
          },
        },
        locale: "en",
        variables: { "problem.title": "Disk full", "system.name": "db-1" },
      });
    });

    it("places a call, reports lifecycle events and the key press with the gather step id", async () => {
      const events: CallEvent[] = [];
      const provider = createSipVoiceProvider({
        pool: new EndpointPool(),
        answerPauseMs: 100,
      });
      await provider.placeCall({
        config: config({}),
        request: {
          callId: "it-call-1",
          to: target({ prefix: "rcd" }),
          locale: "en",
          flow,
          variables: {},
        },
        onEvent: async (event) => void events.push(event),
        tts,
        stt: noSpeechTranscriber,
        assistant: noCallResponder,
        flowNodes: nodes,
      });
      expect(events.map((event) => event.type)).toEqual([
        "answered",
        "digits",
        "completed",
      ]);
      // Asterisk answers these extensions without a 180, so there is no ringing event.
      expect(events[1]).toMatchObject({
        callId: "it-call-1",
        stepId: "alert",
        digits: "1",
      });
    }, 40_000);

    it("reports a callee who never presses a key and hangs up", async () => {
      const events: CallEvent[] = [];
      const provider = createSipVoiceProvider({
        pool: new EndpointPool(),
        answerPauseMs: 0,
      });
      await provider.placeCall({
        config: config({}),
        request: {
          callId: "it-call-2",
          to: target({ prefix: "ply" }),
          locale: "en",
          flow,
          variables: {},
        },
        onEvent: async (event) => void events.push(event),
        tts,
        stt: noSpeechTranscriber,
        assistant: noCallResponder,
        flowNodes: nodes,
      });
      expect(events.map((event) => event.type)).toEqual([
        "answered",
        "completed",
      ]);
      expect(events.at(-1)).toMatchObject({ detail: "The callee hung up" });
    }, 40_000);

    it("test() probes the trunk with OPTIONS and places a short test call", async () => {
      const provider = createSipVoiceProvider({ pool: new EndpointPool() });
      const probe = await provider.testConnection!({ config: config({}), to: "" });
      expect(probe.ok).toBe(true);
      const call = await provider.testConnection!({
        config: config({}),
        to: target({ prefix: "hld" }),
      });
      expect(call).toMatchObject({ ok: true });
    }, 40_000);
  },
);

// Spoken answers. Asterisk plays a recorded phrase ("Yes, I will take it.",
// test-fixtures/it/asterisk/sounds, made with espeak-ng) into the call two
// seconds after it is answered; we record it from the real RTP stream, find the
// end of the speech and transcribe it.
//
// The speech engine here is a FAKE: this plugin cannot import voice-backend's
// whisper engine, and the host running the suite has no whisper.cpp. The fake
// still receives the REAL recording from the RTP stream and refuses it unless
// it is audible speech of about the phrase's length, then answers with the
// phrase. The whisper engine itself is verified for real (espeak-ng speech
// through whisper-cli in the production Alpine packages) by voice-backend's
// whisper-engine.real.test.ts; set IT_SAVE_CAPTURE=<file> to keep the
// recording Asterisk's phrase produced and transcribe it with real whisper
// (done once in the PR verification).

function speechServices({
  heard,
}: {
  heard: Array<{ seconds: number; rms: number }>;
}): {
  stt: SpeechTranscriber;
  assistant: CallResponder;
} {
  const stt: SpeechTranscriber = {
    available: async () => true,
    transcribe: async ({ audio, hints }) => {
      const samples = bytesToPcm16({ bytes: audio });
      let sum = 0;
      for (const sample of samples) sum += sample * sample;
      heard.push({
        seconds: samples.length / 8000,
        rms: Math.sqrt(sum / Math.max(1, samples.length)),
      });
      if (process.env.IT_SAVE_CAPTURE)
        await Bun.write(process.env.IT_SAVE_CAPTURE, audio);
      // Fake engine: only audible speech of about the phrase's length counts.
      const audible = heard.at(-1)!.rms > 300 && heard.at(-1)!.seconds > 0.8;
      return audible
        ? { text: "Yes, I will take it.", confidence: 0.9 }
        : { text: "", confidence: 0 };
    },
  };
  return { stt, assistant: noCallResponder };
}

describeItService("asterisk", "SIP spoken answers against Asterisk", () => {
  const tts: TtsSynthesizer = wholeSynthesizer({
    synthesize: async () => ({
      audio: tonePcm({ ms: 300 }),
      format: "pcm_s16le_8k",
      durationMs: 300,
    }),
  });
  const spokenGraph = (timeoutSeconds: number): FlowGraph => ({
    entryNodeId: "ask",
    nodes: [
      {
        id: "ask",
        type: "voice.listen",
        prompt: { en: "Can you take this? Say yes." },
        timeoutSeconds,
        maxSeconds: 8,
        mode: "keywords",
        keys: ["1"],
        intents: [
          {
            id: "acknowledge",
            label: "Acknowledge",
            phrases: { en: ["yes", "take it"] },
          },
          { id: "decline", label: "Decline", phrases: { en: ["no"] } },
        ],
        maxRetries: 0,
      },
      {
        id: "ack",
        type: "voice.action",
        action: "acknowledge",
        confirm: { en: "Thank you." },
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
    ],
  });
  let spokenFlow!: CompiledCallFlow;
  beforeAll(async () => {
    spokenFlow = await compileCallFlow({
      flow: { id: "spoken", graph: spokenGraph(8) },
      locale: "en",
      variables: {},
    });
  });

  it("records the phrase Asterisk speaks, ends it at the silence and returns it as 8 kHz PCM", async () => {
    const to = target({ prefix: "spk" });
    const call = answered(
      await dial({ config: config({}), to, pool: new EndpointPool() }),
    );
    try {
      const startedAt = Date.now();
      const heard = await call.listen({
        promptPcm: tonePcm({ ms: 300 }),
        timeoutMs: 8000,
        maxMs: 8000,
      });
      expect(heard.reason).toBe("speech");
      if (heard.reason !== "speech") throw new Error("unreachable");
      expect(heard.endedBy).toBe("silence");
      // Asterisk starts speaking 2 s in, says ~1.5 s, then the 0.9 s hangover.
      expect(Date.now() - startedAt).toBeGreaterThan(2500);
      expect(Date.now() - startedAt).toBeLessThan(7000);
      const seconds = heard.pcm.length / 2 / 8000;
      expect(seconds).toBeGreaterThan(1);
      expect(seconds).toBeLessThan(4.5);
      expect(call.stats.audioPacketsReceived).toBeGreaterThan(50);
    } finally {
      await call.hangup();
    }
  }, 30_000);

  it("times out when the caller says nothing", async () => {
    const to = target({ prefix: "qui" });
    const call = answered(
      await dial({ config: config({}), to, pool: new EndpointPool() }),
    );
    try {
      expect(await call.listen({ timeoutMs: 1500, maxMs: 4000 })).toEqual({
        reason: "timeout",
      });
    } finally {
      await call.hangup();
    }
  }, 20_000);

  it("runs a listen step through the provider: transcribes the phrase, reports a speech event and acknowledges", async () => {
    const events: CallEvent[] = [];
    const heard: Array<{ seconds: number; rms: number }> = [];
    const provider = createSipVoiceProvider({
      pool: new EndpointPool(),
      answerPauseMs: 100,
    });
    await provider.placeCall({
      config: config({}),
      request: {
        callId: "it-speech-1",
        to: target({ prefix: "spk" }),
        locale: "en",
        flow: spokenFlow,
        variables: {},
      },
      onEvent: async (event) => void events.push(event),
      tts,
      ...speechServices({ heard }),
      flowNodes: nodes,
    });
    expect(events.map((event) => event.type)).toEqual([
      "answered",
      "speech",
      "completed",
    ]);
    const speech = events[1] as Extract<CallEvent, { type: "speech" }>;
    expect(speech).toMatchObject({ callId: "it-speech-1", stepId: "ask" });
    expect(speech.text.toLowerCase()).toContain("yes");
    expect(heard).toHaveLength(1);
    expect(heard[0]!.rms).toBeGreaterThan(300);
    // The platform replays the events through the same interpreter: the phrase acknowledges.
    let state = initialInterpreterState();
    for (const event of [
      { type: "start" as const },
      {
        type: "speech" as const,
        stepId: speech.stepId,
        text: speech.text,
        confidence: speech.confidence,
      },
    ]) {
      state = interpretCall({ flow: spokenFlow, state, event, nodes }).state;
    }
    expect(state.outcome).toBe("acknowledge");
  }, 60_000);

  /**
   * A recognition that listens along (still a fake engine): it judges the turn
   * finished after 480 ms of quiet behind speech, as the real one does, and
   * answers only when it was fed audible speech.
   */
  function streamingServices(seen: { loudMs: number; finished: number }) {
    const { stt, assistant } = speechServices({ heard: [] });
    stt.openStream = ({ onEndOfTurn }) => {
      let atMs = 0;
      let quietMs = 0;
      return {
        push: ({ audio }) => {
          const samples = bytesToPcm16({ bytes: audio });
          let sum = 0;
          for (const sample of samples) sum += sample * sample;
          const ms = samples.length / 8;
          atMs += ms;
          if (Math.sqrt(sum / Math.max(1, samples.length)) > 300) {
            seen.loudMs += ms;
            quietMs = 0;
          } else if (seen.loudMs > 0) {
            quietMs += ms;
            if (quietMs >= 480 && quietMs - ms < 480) onEndOfTurn?.({ atMs });
          }
        },
        finish: async () => {
          seen.finished += 1;
          return { text: "Yes, I will take it.", confidence: 0.9 };
        },
        abort: () => {},
      };
    };
    return { stt, assistant };
  }

  it("answers by voice through live recognition and ends the answer sooner", async () => {
    const events: CallEvent[] = [];
    const seen = { loudMs: 0, finished: 0 };
    const provider = createSipVoiceProvider({
      pool: new EndpointPool(),
      answerPauseMs: 100,
    });
    await provider.placeCall({
      config: config({}),
      request: {
        callId: "it-speech-3",
        to: target({ prefix: "spk" }),
        locale: "en",
        flow: spokenFlow,
        variables: {},
      },
      onEvent: async (event) => void events.push(event),
      tts,
      ...streamingServices(seen),
      flowNodes: nodes,
    });
    expect(events.map((event) => event.type)).toEqual([
      "answered",
      "speech",
      "completed",
    ]);
    const speech = events[1] as Extract<CallEvent, { type: "speech" }>;
    console.log("live recognition timing", JSON.stringify(speech.timing));
    expect(seen.loudMs).toBeGreaterThan(500);
    expect(seen.finished).toBe(1);
    // Half a second of quiet, not the 0.9 s of the silence rule.
    expect(speech.timing?.silenceMs).toBeGreaterThanOrEqual(500);
    expect(speech.timing?.silenceMs).toBeLessThan(800);
    expect(speech.timing?.recognitionMs).toBeLessThan(200);
  }, 60_000);

  it("reports nobody speaking as a timeout event", async () => {
    const events: CallEvent[] = [];
    const provider = createSipVoiceProvider({
      pool: new EndpointPool(),
      answerPauseMs: 0,
    });
    const shortFlow = await compileCallFlow({
      flow: { id: "short", graph: spokenGraph(2) },
      locale: "en",
      variables: {},
    });
    await provider.placeCall({
      config: config({}),
      request: {
        callId: "it-speech-2",
        to: target({ prefix: "qui" }),
        locale: "en",
        flow: shortFlow,
        variables: {},
      },
      onEvent: async (event) => void events.push(event),
      tts,
      ...speechServices({ heard: [] }),
      flowNodes: nodes,
    });
    expect(events.map((event) => event.type)).toEqual([
      "answered",
      "timeout",
      "completed",
    ]);
  }, 40_000);
});

describe("itServices.asterisk registry", () => {
  it("exposes the fixture users", async () => {
    expect(asterisk.users.alice.password).toBe("alice-pass");
    expect(asterisk.rtpPortMin).toBeLessThan(asterisk.rtpPortMax);
  });
});
