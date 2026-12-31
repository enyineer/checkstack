import { afterEach, describe, expect, it } from "bun:test";
import {
  compileCallFlow as compileFlow,
  noCallResponder,
  noSpeechTranscriber,
  type TtsSynthesizer,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import {
  type CallEvent,
  type PlaceCallRequest,
} from "@checkstack/voice-common";
import { createSipVoiceProvider } from "./provider";
import { EndpointPool } from "./sip/endpoint-pool";
import { tonePcm } from "./rtp/tone";
import { testConfig } from "./test-support/config";
import {
  answerSdp,
  startFakeTrunk,
  type FakeTrunk,
  type RequestContext,
} from "./test-support/fake-trunk";

import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";

const nodes = createBuiltInFlowNodeTypeRegistry();
const compileCallFlow = (
  args: Omit<Parameters<typeof compileFlow>[0], "nodes">,
) => compileFlow({ ...args, nodes });

const trunks: FakeTrunk[] = [];
afterEach(async () => {
  for (const trunk of trunks.splice(0)) await trunk.stop();
});

async function trunk(onRequest: (context: RequestContext) => void) {
  const started = await startFakeTrunk({ onRequest });
  trunks.push(started);
  return started;
}

async function until(check: () => boolean, ms = 4000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("condition not met in time");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const tts: TtsSynthesizer = wholeSynthesizer({
  synthesize: async () => ({
    audio: tonePcm({ ms: 400 }),
    format: "pcm_s16le_8k",
    durationMs: 400,
  }),
});

const flow = await compileCallFlow({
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
          timeoutSeconds: 1,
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
  locale: "en",
  variables: { "system.name": "db-1" },
});

function request({ callId }: { callId: string }): PlaceCallRequest {
  return { callId, to: "+4915112345678", locale: "en", flow, variables: {} };
}

function newProvider() {
  const pool = new EndpointPool({ t1Ms: 40, t2Ms: 160 });
  return createSipVoiceProvider({ pool, answerPauseMs: 0 });
}

function collect() {
  const events: CallEvent[] = [];
  return {
    events,
    onEvent: async (event: CallEvent) => void events.push(event),
  };
}

function answering(started: () => FakeTrunk) {
  return ({ request: req, reply }: RequestContext) => {
    if (req.method === "INVITE") {
      reply({ status: 180 });
      reply({
        status: 200,
        headers: [
          { name: "contact", value: "<sip:trunk@127.0.0.1>" },
          { name: "content-type", value: "application/sdp" },
        ],
        body: answerSdp({ rtpPort: started().rtpPort }),
      });
    } else reply({ status: 200 });
  };
}

describe("sip VoiceProvider", () => {
  it("is a well-formed provider whose config schema is the SIP schema", async () => {
    const provider = newProvider();
    expect(provider.id).toBe("sip");
    expect(provider.config.version).toBe(2);
    expect(
      provider.config.schema.safeParse({ host: "x", fromNumber: "1" }).success,
    ).toBe(true);
    expect(provider.config.schema.safeParse({ host: "" }).success).toBe(false);
    expect(provider.capabilities).toMatchObject({
      usesPlatformSpeech: true,
      sip: true,
    });
  });

  it("runs the flow: ringing, answered, digits with the gather step id, completed", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const { events, onEvent } = collect();
    const provider = newProvider();
    const placing = provider.placeCall({
      config: testConfig({ port: active.sipPort }),
      request: request({ callId: "call-1" }),
      onEvent,
      tts,
      stt: noSpeechTranscriber,
      assistant: noCallResponder,
      flowNodes: nodes,
    });
    await until(() => active.rtp.length > 8);
    await active.sendDigit({ digit: "1" });
    await placing;

    expect(events.map((event) => event.type)).toEqual([
      "ringing",
      "answered",
      "digits",
      "completed",
    ]);
    const digits = events.find((event) => event.type === "digits");
    expect(digits).toMatchObject({
      callId: "call-1",
      stepId: "alert",
      digits: "1",
    });
    for (const event of events) expect(Date.parse(event.at)).not.toBeNaN();
    // After the confirmation the provider hangs up with a BYE.
    expect(active.requests.some((req) => req.method === "BYE")).toBe(true);
  });

  it("reports a timeout as a timeout event with the step id and still completes", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const { events, onEvent } = collect();
    await newProvider().placeCall({
      config: testConfig({ port: active.sipPort }),
      request: request({ callId: "call-2" }),
      onEvent,
      tts,
      stt: noSpeechTranscriber,
      assistant: noCallResponder,
      flowNodes: nodes,
    });
    expect(events.map((event) => event.type)).toEqual([
      "ringing",
      "answered",
      "timeout",
      "completed",
    ]);
    expect(events[2]).toMatchObject({ type: "timeout", stepId: "alert" });
  });

  it("reports a hang-up by the callee as completed", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const { events, onEvent } = collect();
    const placing = newProvider().placeCall({
      config: testConfig({ port: active.sipPort }),
      request: request({ callId: "call-3" }),
      onEvent,
      tts,
      stt: noSpeechTranscriber,
      assistant: noCallResponder,
      flowNodes: nodes,
    });
    await until(
      () =>
        active.requests.some((req) => req.method === "ACK") &&
        active.rtp.length > 5,
    );
    const invite = active.requests[0];
    const header = (name: string) =>
      invite.headers.find((candidate) => candidate.name === name)
        ?.value as string;
    active.sendRequest({
      kind: "request",
      method: "BYE",
      uri: "sip:1000@127.0.0.1",
      headers: [
        { name: "via", value: "SIP/2.0/UDP 127.0.0.1;branch=z9hG4bKb" },
        { name: "from", value: "<sip:100@127.0.0.1>;tag=trunk-tag" },
        {
          name: "to",
          value: `<sip:1000@127.0.0.1>;tag=${/tag=([^;>]+)/.exec(header("from"))?.[1]}`,
        },
        { name: "call-id", value: header("call-id") },
        { name: "cseq", value: "3 BYE" },
      ],
      body: "",
    });
    await placing;
    expect(events.at(-1)).toMatchObject({
      type: "completed",
      detail: "The callee hung up",
    });
    expect(events.some((event) => event.type === "digits")).toBe(false);
  });

  it("reports busy, no_answer and failed outcomes with detail and no completed event", async () => {
    const outcomes: Array<[number, CallEvent["type"]]> = [
      [486, "busy"],
      [480, "no_answer"],
      [503, "failed"],
    ];
    for (const [status, expected] of outcomes) {
      const active = await trunk(({ request: req, reply }) => {
        if (req.method === "INVITE") reply({ status });
      });
      const { events, onEvent } = collect();
      await newProvider().placeCall({
        config: testConfig({ port: active.sipPort }),
        request: request({ callId: `call-${status}` }),
        onEvent,
        tts,
        stt: noSpeechTranscriber,
        assistant: noCallResponder,
        flowNodes: nodes,
      });
      expect(events.map((event) => event.type)).toEqual([expected]);
      const [event] = events;
      expect(
        event?.type === "failed"
          ? event.failure.message
          : (event as { detail?: string }).detail,
      ).toContain(String(status));
    }
  });

  it("turns an invalid configuration into a failed event instead of throwing", async () => {
    const { events, onEvent } = collect();
    await newProvider().placeCall({
      config: { host: "", fromNumber: "" },
      request: request({ callId: "call-bad" }),
      onEvent,
      tts,
      stt: noSpeechTranscriber,
      assistant: noCallResponder,
      flowNodes: nodes,
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "failed" });
    expect(
      (events[0] as { failure: { message: string } }).failure.message,
    ).toContain("Invalid SIP configuration");
  });

  it("ignores a duplicate placeCall for a callId already running on this pod", async () => {
    let invites = 0;
    let active!: FakeTrunk;
    active = await trunk((context) => {
      if (context.request.method === "INVITE") invites++;
      answering(() => active)(context);
    });
    const provider = newProvider();
    const first = collect();
    const second = collect();
    const args = {
      config: testConfig({ port: active.sipPort }),
      request: request({ callId: "same" }),
      tts,
      stt: noSpeechTranscriber,
      assistant: noCallResponder,
      flowNodes: nodes,
    };
    const one = provider.placeCall({ ...args, onEvent: first.onEvent });
    const two = provider.placeCall({ ...args, onEvent: second.onEvent });
    await Promise.all([one, two]);
    expect(invites).toBe(1);
    expect(second.events).toHaveLength(0);
  });

  it("keeps the call alive when reporting an event fails", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    let calls = 0;
    await newProvider().placeCall({
      config: testConfig({ port: active.sipPort }),
      request: request({ callId: "call-flaky" }),
      onEvent: async () => {
        calls++;
        throw new Error("platform unavailable");
      },
      tts,
      stt: noSpeechTranscriber,
      assistant: noCallResponder,
      flowNodes: nodes,
    });
    expect(calls).toBeGreaterThanOrEqual(3);
  });

  it("reports the progress in order, without making the call wait for a slow store", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const stored: string[] = [];
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const placing = newProvider().placeCall({
      config: testConfig({ port: active.sipPort }),
      request: request({ callId: "call-slow-store" }),
      onEvent: async (event) => {
        if (event.type === "ringing") await slow;
        stored.push(event.type);
      },
      tts: wholeSynthesizer({
        synthesize: async (args) => {
          // The greeting is being produced: the call did not wait.
          release();
          return tts.synthesize(args);
        },
      }),
      stt: noSpeechTranscriber,
      assistant: noCallResponder,
      flowNodes: nodes,
    });
    await placing;
    expect(stored.slice(0, 2)).toEqual(["ringing", "answered"]);
    expect(stored.at(-1)).toBe("completed");
  });

  it("cancels a ringing call when the platform aborts it", async () => {
    const active = await trunk(({ request: req, reply }) => {
      if (req.method === "INVITE") reply({ status: 180 });
      if (req.method === "CANCEL") {
        reply({ status: 200 });
        reply({ status: 487 });
      }
    });
    const controller = new AbortController();
    const { events, onEvent } = collect();
    const placing = newProvider().placeCall({
      config: testConfig({ port: active.sipPort }),
      request: request({ callId: "call-abort" }),
      onEvent,
      tts,
      stt: noSpeechTranscriber,
      assistant: noCallResponder,
      flowNodes: nodes,
      signal: controller.signal,
    });
    await until(() => events.some((event) => event.type === "ringing"));
    controller.abort();
    await placing;
    expect(active.requests.some((req) => req.method === "CANCEL")).toBe(true);
    expect(events.at(-1)?.type).toBe("failed");
  });

  describe("test()", () => {
    it("rejects an invalid config readably", async () => {
      const result = await newProvider().testConnection!({
        config: { host: "" },
        to: "",
      });
      expect(result.ok).toBe(false);
      expect(result.message).toContain("Invalid SIP configuration");
    });

    it("probes the trunk with OPTIONS when no destination is given", async () => {
      const active = await trunk(({ request: req, reply }) => {
        if (req.method === "OPTIONS") reply({ status: 200 });
      });
      const result = await newProvider().testConnection!({
        config: testConfig({ port: active.sipPort }),
        to: "",
      });
      expect(result).toMatchObject({ ok: true });
      expect(result.message).toContain("200 OK");
      expect(active.requests[0].method).toBe("OPTIONS");
    });

    it("treats a 401 to OPTIONS as reachable and silence as unreachable", async () => {
      const authRequired = await trunk(({ request: req, reply }) => {
        if (req.method === "OPTIONS") reply({ status: 401 });
      });
      expect(
        (
          await newProvider().testConnection!({
            config: testConfig({ port: authRequired.sipPort }),
            to: "",
          })
        ).ok,
      ).toBe(true);
      const silent = await trunk(() => {});
      const pool = new EndpointPool({ t1Ms: 20, t2Ms: 40 });
      const quick = createSipVoiceProvider({ pool });
      const result = await quick.testConnection!({
        config: testConfig({ port: silent.sipPort }),
        to: "",
      });
      // Many trunks ignore OPTIONS: not a finding against the provider.
      expect(result).toMatchObject({
        ok: false,
        message:
          "The provider didn't answer the check. Place a test call to be sure.",
        failure: { cause: "unknown" },
      });
    }, 15_000);

    it("counts a registration as proof, also when OPTIONS is ignored", async () => {
      const registrar = await trunk(({ request: req, reply }) => {
        if (req.method === "REGISTER") reply({ status: 200 });
      });
      const pool = new EndpointPool({ t1Ms: 20, t2Ms: 40 });
      const result = await createSipVoiceProvider({ pool }).testConnection!({
        config: testConfig({
          port: registrar.sipPort,
          overrides: {
            register: true,
            username: "checkstack",
            password: "secret",
          },
        }),
        to: "",
      });
      expect(result).toMatchObject({ ok: true, checked: "sign-in" });
    }, 15_000);

    it("blames the provider when its name or connection fails", async () => {
      const pool = new EndpointPool({
        t1Ms: 20,
        t2Ms: 40,
        dns: {
          resolveSrv: async () => [],
          lookup: async () => [],
        },
      });
      const unknownName = await createSipVoiceProvider({ pool })
        .testConnection!({
        config: testConfig({ port: 5060, overrides: { host: "sip.invalid" } }),
        to: "",
      });
      expect(unknownName).toMatchObject({
        ok: false,
        failure: { cause: "provider", stage: "reach" },
      });

      const stopped = await trunk(() => {});
      const port = stopped.sipPort;
      await stopped.stop();
      trunks.splice(trunks.indexOf(stopped), 1);
      const refused = await createSipVoiceProvider({
        pool: new EndpointPool({ t1Ms: 20, t2Ms: 40 }),
      }).testConnection!({
        config: testConfig({ port, overrides: { transport: "tcp" } }),
        to: "",
      });
      expect(refused).toMatchObject({
        ok: false,
        failure: { cause: "provider", stage: "reach" },
      });
    }, 15_000);

    it("places a short test call that plays a chime, or speaks when a synthesizer is given", async () => {
      let active!: FakeTrunk;
      active = await trunk(answering(() => active));
      const chime = await newProvider().testConnection!({
        config: testConfig({ port: active.sipPort }),
        to: "+4915112345678",
      });
      expect(chime).toMatchObject({ ok: true });
      expect(chime.message).toContain("test chime");
      expect(active.requests.some((req) => req.method === "BYE")).toBe(true);

      let spoken = "";
      const speaking = await (
        newProvider().testConnection as unknown as (
          args: unknown,
        ) => Promise<{ ok: boolean; message: string }>
      )({
        config: testConfig({ port: active.sipPort }),
        to: "+4915112345678",
        tts: wholeSynthesizer({
          synthesize: async ({ text }) => {
            spoken = text;
            return {
              audio: tonePcm({ ms: 200 }),
              format: "pcm_s16le_8k",
              durationMs: 200,
            };
          },
        }),
      });
      expect(speaking.message).toContain("spoken test sentence");
      expect(spoken).toBe("This is a test call from Checkstack.");
    });

    it("reports a test call that does not connect", async () => {
      const active = await trunk(({ request: req, reply }) => {
        if (req.method === "INVITE") reply({ status: 486 });
      });
      const result = await newProvider().testConnection!({
        config: testConfig({ port: active.sipPort }),
        to: "100",
      });
      expect(result.ok).toBe(false);
      expect(result.message).toContain("busy");
    });
  });
});
