import { afterEach, describe, expect, it } from "bun:test";
import { createServer, type Server } from "node:net";
import { createBuiltInFlowNodeTypeRegistry } from "@checkstack/voice-backend/flow-nodes";
import {
  compileCallFlow,
  noCallResponder,
  noSpeechTranscriber,
  wholeSynthesizer,
} from "@checkstack/voice-backend-api";
import type { CallEvent } from "@checkstack/voice-common";
import type { SipConfig } from "./config";
import { dial } from "./outbound-call";
import { createSipVoiceProvider } from "./provider";
import { tonePcm } from "./rtp/tone";
import { EndpointPool } from "./sip/endpoint-pool";
import { getHeader } from "./sip/message";
import type { SipDns } from "./sip/resolve";
import { testConfig } from "./test-support/config";
import {
  answerSdp,
  startFakeTrunk,
  type FakeTrunk,
  type RequestContext,
} from "./test-support/fake-trunk";

const trunks: FakeTrunk[] = [];
const servers: Server[] = [];
afterEach(async () => {
  for (const started of trunks.splice(0)) await started.stop();
  for (const server of servers.splice(0)) server.close();
});

async function trunk(onRequest: (context: RequestContext) => void) {
  const started = await startFakeTrunk({ onRequest });
  trunks.push(started);
  return started;
}

const methods = (started: FakeTrunk) =>
  started.requests.map((request) => request.method);

async function until(check: () => boolean, ms = 3000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("condition not met in time");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** A working trunk: sign-in without a challenge, answers every call. */
async function working() {
  let started!: FakeTrunk;
  started = await trunk(({ request, reply }) => {
    if (request.method !== "INVITE") return reply({ status: 200 });
    reply({ status: 180 });
    reply({
      status: 200,
      headers: [
        { name: "contact", value: "<sip:trunk@127.0.0.1>" },
        { name: "content-type", value: "application/sdp" },
      ],
      body: answerSdp({ rtpPort: started.rtpPort }),
    });
  });
  return started;
}

/** SRV records pointing at these ports on loopback, best first. */
function poolFor(...ports: number[]) {
  const dns: SipDns = {
    resolveSrv: async () =>
      ports.map((port, index) => ({
        name: `s${index}.example.test`,
        port,
        priority: index,
        weight: 0,
      })),
    lookup: async () => [{ address: "127.0.0.1", family: 4 }],
  };
  return new EndpointPool({ t1Ms: 40, t2Ms: 160, dns });
}

function config(overrides: Partial<SipConfig> = {}): SipConfig {
  return testConfig({
    port: 5060,
    overrides: { host: "sip.example.test", ...overrides },
  });
}

const signIn = { register: true, username: "alice", password: "pw" };

describe("failover between the servers of a provider", () => {
  it("skips a silent server: signs in, calls and completes the flow on the second one", async () => {
    const silent = await trunk(() => {});
    const good = await working();
    const nodes = createBuiltInFlowNodeTypeRegistry();
    const flow = await compileCallFlow({
      nodes,
      locale: "en",
      variables: {},
      flow: {
        id: "f",
        graph: {
          entryNodeId: "alert",
          nodes: [
            {
              id: "alert",
              type: "voice.keypress",
              prompt: { en: "Press 1." },
              keys: ["1"],
              timeoutSeconds: 1,
              maxRetries: 0,
            },
          ],
          edges: [],
        },
      },
    });
    const events: CallEvent[] = [];
    const provider = createSipVoiceProvider({
      pool: poolFor(silent.sipPort, good.sipPort),
      answerPauseMs: 0,
    });
    await provider.placeCall({
      config: config({ ...signIn, fromNumber: "+49 (30) 123/45" }),
      request: {
        callId: "failover",
        to: "0251/123 45",
        locale: "en",
        flow,
        variables: {},
      },
      onEvent: async (event) => void events.push(event),
      tts: wholeSynthesizer({
        synthesize: async () => ({
          audio: tonePcm({ ms: 100 }),
          format: "pcm_s16le_8k",
          durationMs: 100,
        }),
      }),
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
    expect(methods(silent).every((method) => method === "REGISTER")).toBe(true);
    expect(methods(good)).toContain("REGISTER");
    expect(methods(good).filter((m) => m === "INVITE")).toHaveLength(1);
    const invite = good.requests.find((r) => r.method === "INVITE")!;
    // The domain stays the configured one; numbers go out without separators.
    expect(invite.uri).toBe("sip:025112345@sip.example.test");
    expect(getHeader({ message: invite, name: "from" })).toContain(
      "<sip:+493012345@sip.example.test>",
    );
    expect(getHeader({ message: invite, name: "contact" })).toContain(
      "sip:+493012345@",
    );
  }, 15_000);

  it("places an unregistered call on the second server, and cancels it at a first one that answers late", async () => {
    let lateReply: RequestContext["reply"] | undefined;
    const slow = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") lateReply = reply;
      else reply({ status: 200 });
    });
    const good = await working();
    const result = await dial({
      config: config(),
      to: "100",
      pool: poolFor(slow.sipPort, good.sipPort),
    });
    if (result.kind !== "answered") throw new Error(result.detail);
    lateReply!({ status: 180 });
    await until(() => methods(slow).includes("CANCEL"));
    await result.call.hangup();
  }, 15_000);

  it.each([403, 404, 603])(
    "does not try the next server when a call is answered with %p",
    async (status) => {
      const refusing = await trunk(({ request, reply }) => {
        if (request.method === "INVITE") reply({ status });
      });
      const good = await working();
      const result = await dial({
        config: config(),
        to: "100",
        pool: poolFor(refusing.sipPort, good.sipPort),
      });
      expect(result.kind).toBe("failed");
      expect(good.requests).toHaveLength(0);
    },
  );

  it("does not try the next server when the sign-in is refused", async () => {
    const refusing = await trunk(({ reply }) => reply({ status: 403 }));
    const good = await working();
    const result = await dial({
      config: config(signIn),
      to: "100",
      pool: poolFor(refusing.sipPort, good.sipPort),
    });
    expect(result).toEqual({
      kind: "failed",
      detail:
        "The provider rejected the sign-in (403 Forbidden). Check the username and password.",
      failure: expect.objectContaining({ cause: "provider", stage: "sign-in" }),
    });
    expect(good.requests).toHaveLength(0);
  });

  it("never places the call again once a server has answered anything", async () => {
    // 100 Trying, then silence: the ring time runs out on the same server.
    const trying = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") reply({ status: 100 });
      if (request.method === "CANCEL") reply({ status: 200 });
    });
    const good = await working();
    const result = await dial({
      config: config({ ringTimeoutSeconds: 1 }),
      to: "100",
      pool: poolFor(trying.sipPort, good.sipPort),
    });
    expect(result.kind).toBe("no_answer");
    expect(good.requests).toHaveLength(0);
  }, 15_000);

  it("says that nobody answered when every server is silent", async () => {
    const one = await trunk(() => {});
    const two = await trunk(() => {});
    const result = await dial({
      config: config(signIn),
      to: "100",
      pool: poolFor(one.sipPort, two.sipPort),
    });
    expect(result).toEqual({
      kind: "failed",
      detail: `The provider at sip.example.test did not answer the sign-in (tried 127.0.0.1:${one.sipPort}, 127.0.0.1:${two.sipPort}). Check the provider address, port and connection type, and that your firewall lets SIP traffic through.`,
      failure: expect.objectContaining({ cause: "provider", stage: "reach" }),
    });
  }, 15_000);

  it("moves on when a TCP connection is refused", async () => {
    const listen = async (server: Server) => {
      const listening = Promise.withResolvers<void>();
      server.listen(0, "127.0.0.1", listening.resolve);
      await listening.promise;
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("no port");
      return address.port;
    };
    const closed = createServer();
    const refusedPort = await listen(closed);
    closed.close();
    const open = createServer((socket) => {
      socket.on("data", (data) => {
        const lines = data
          .toString()
          .split("\r\n")
          .filter((line) => /^(via|from|to|call-id|cseq):/i.test(line));
        socket.write(
          `SIP/2.0 200 OK\r\n${lines.join("\r\n")}\r\nContent-Length: 0\r\n\r\n`,
        );
      });
    });
    servers.push(open);
    const openPort = await listen(open);
    const result = await createSipVoiceProvider({
      pool: poolFor(refusedPort, openPort),
    }).testConnection!({ config: config({ transport: "tcp" }), to: "" });
    expect(result.message).toContain("200 OK from 127.0.0.1");
    expect(result.ok).toBe(true);
  });
});

/** A trunk that answers every INVITE (or sign-in) with 503. */
const overloaded = ({ before = [] }: { before?: number[] } = {}) =>
  trunk(({ request, reply }) => {
    if (request.method === "ACK") return;
    for (const status of before) reply({ status });
    reply({ status: 503 });
  });

describe("503 Service Unavailable", () => {
  it("moves the call to the next server", async () => {
    const busy = await overloaded({ before: [100] });
    const good = await working();
    const result = await dial({
      config: config(),
      to: "+4915112345678",
      pool: poolFor(busy.sipPort, good.sipPort),
    });
    expect(result.kind).toBe("answered");
    if (result.kind === "answered") await result.call.hangup();
    expect(methods(good)).toContain("INVITE");
  });

  it("moves the sign-in and the call to the next server", async () => {
    const busy = await overloaded();
    const good = await working();
    const result = await dial({
      config: config(signIn),
      to: "+4915112345678",
      pool: poolFor(busy.sipPort, good.sipPort),
    });
    expect(result.kind).toBe("answered");
    if (result.kind === "answered") await result.call.hangup();
    expect(methods(busy)).not.toContain("INVITE");
  });

  it("never places a second call after ringing", async () => {
    const rang = await overloaded({ before: [180] });
    const good = await working();
    const result = await dial({
      config: config(),
      to: "+4915112345678",
      pool: poolFor(rang.sipPort, good.sipPort),
    });
    expect(result).toEqual({
      kind: "failed",
      detail: "503 Service Unavailable",
      failure: expect.objectContaining({ cause: "provider", stage: "call" }),
    });
    expect(good.requests).toHaveLength(0);
  });

  it.each([500, 502, 504])("does not fail over on %i", async (status) => {
    const failing = await trunk(({ request, reply }) => {
      if (request.method !== "ACK") reply({ status });
    });
    const good = await working();
    const result = await dial({
      config: config(),
      to: "+4915112345678",
      pool: poolFor(failing.sipPort, good.sipPort),
    });
    expect(result.kind).toBe("failed");
    expect(good.requests).toHaveLength(0);
  });

  it("is reported when no other server does better", async () => {
    const busy = await overloaded();
    const silent = await trunk(() => {});
    const result = await dial({
      config: config(),
      to: "+4915112345678",
      pool: poolFor(busy.sipPort, silent.sipPort),
    });
    expect(result).toEqual({
      kind: "failed",
      detail: "503 Service Unavailable",
      failure: expect.objectContaining({ cause: "provider", stage: "call" }),
    });
  });
});
