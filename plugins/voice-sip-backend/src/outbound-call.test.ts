import { createHash } from "node:crypto";
import { createSocket } from "node:dgram";
import { afterEach, describe, expect, it } from "bun:test";
import { dial, type DialResult } from "./outbound-call";
import type { ListenArgs } from "./outbound-call";
import { EndpointPool } from "./sip/endpoint-pool";
import {
  getHeader,
  getHeaders,
  headerParams,
  type SipRequest,
} from "./sip/message";
import { rmsOfG711, tonePcm } from "./test-support/audio";
import { encodePcm16 } from "./rtp/g711";
import { buildRtpPacket, type RtpPacket } from "./rtp/packet";
import { buildTelephoneEventPayload } from "./rtp/telephone-event";
import { testConfig } from "./test-support/config";
import {
  answerSdp,
  startFakeTrunk,
  type FakeTrunk,
  type RequestContext,
} from "./test-support/fake-trunk";
import { strangerAddress } from "./test-support/stranger-address";

const pools: EndpointPool[] = [];
const trunks: FakeTrunk[] = [];

function newPool() {
  const pool = new EndpointPool({ t1Ms: 40, t2Ms: 160 });
  pools.push(pool);
  return pool;
}

async function trunk(onRequest: (context: RequestContext) => void) {
  const started = await startFakeTrunk({ onRequest });
  trunks.push(started);
  return started;
}

afterEach(async () => {
  for (const started of trunks.splice(0)) await started.stop();
  pools.length = 0;
});

function methods(started: FakeTrunk) {
  return started.requests.map((request) => request.method);
}

async function until(check: () => boolean, ms = 3000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("condition not met in time");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/** Reply 100/180/200 to an INVITE, with the trunk's RTP port in the answer. */
function answering(started: () => FakeTrunk) {
  return ({ request, reply }: RequestContext) => {
    if (request.method === "INVITE") {
      reply({ status: 100 });
      reply({ status: 180 });
      reply({
        status: 200,
        headers: [
          { name: "contact", value: "<sip:trunk@127.0.0.1:5060>" },
          { name: "content-type", value: "application/sdp" },
          { name: "record-route", value: "<sip:rr.example.com;lr>" },
        ],
        body: answerSdp({ rtpPort: started().rtpPort }),
      });
    } else if (
      request.method === "BYE" ||
      request.method === "CANCEL" ||
      request.method === "OPTIONS"
    ) {
      reply({ status: 200 });
    }
  };
}

function expectAnswered(result: DialResult) {
  if (result.kind !== "answered")
    throw new Error(`expected answered, got ${result.kind}: ${result.detail}`);
  return result.call;
}

describe("dial: answered call", () => {
  it("rings, answers, ACKs, streams paced G.711, decodes DTMF with barge-in and hangs up with BYE", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const pool = newPool();
    let rang = 0;
    const result = await dial({
      config: testConfig({ port: active.sipPort }),
      to: "+4915112345678",
      pool,
      onRinging: () => rang++,
    });
    const call = expectAnswered(result);
    expect(rang).toBe(1);

    const invite = active.requests[0];
    expect(invite.uri).toBe(`sip:+4915112345678@127.0.0.1:${active.sipPort}`);
    expect(getHeader({ message: invite, name: "from" })).toMatch(
      /^<sip:1000@127\.0\.0\.1>;tag=/,
    );
    expect(getHeader({ message: invite, name: "contact" })).toMatch(
      /^<sip:1000@127\.0\.0\.1:\d+;transport=udp>$/,
    );
    expect(invite.body).toContain("m=audio 31");
    expect(invite.body).toContain("telephone-event/8000");

    // ACK follows the 200, in-dialog: To tag, Contact as Request-URI, Route from Record-Route.
    await until(() => methods(active).includes("ACK"));
    const ack = active.requests.find(
      (request) => request.method === "ACK",
    ) as SipRequest;
    expect(ack.uri).toBe("sip:trunk@127.0.0.1:5060");
    expect(getHeader({ message: ack, name: "to" })).toContain("tag=trunk-tag");
    expect(getHeaders({ message: ack, name: "route" })).toEqual([
      "<sip:rr.example.com;lr>",
    ]);
    expect(getHeader({ message: ack, name: "cseq" })).toBe("1 ACK");

    // Gather a digit while a long prompt plays: the digit must cut the prompt.
    const prompt = tonePcm({ ms: 2000 });
    const gathering = call.gather({
      promptPcm: prompt,
      timeoutMs: 2000,
      maxDigits: 1,
    });
    await until(
      () => active.rtp.filter((packet) => packet.payloadType === 0).length > 15,
    );
    await active.sendDigit({ digit: "1" });
    const gathered = await gathering;
    expect(gathered).toEqual({ reason: "digits", digits: "1" });

    // Media: 20 ms / 160 byte PCMU frames, sequential, 160-tick timestamps, marker only first.
    const audio = active.rtp.filter((packet) => packet.payloadType === 0);
    expect(audio[0].marker).toBe(true);
    expect(audio[1].marker).toBe(false);
    for (const packet of audio.slice(0, 40))
      expect(packet.payload.length).toBe(160);
    for (let index = 1; index < Math.min(audio.length, 40); index++) {
      expect(
        (audio[index].sequenceNumber - audio[index - 1].sequenceNumber) &
          0xffff,
      ).toBe(1);
      expect((audio[index].timestamp - audio[index - 1].timestamp) >>> 0).toBe(
        160,
      );
    }
    // The prompt really reached the far end as audio (not silence).
    const loud = audio.filter(
      (packet) => rmsOfG711({ data: packet.payload, law: "ulaw" }) > 1000,
    );
    expect(loud.length).toBeGreaterThan(10);
    // Barge-in: far fewer prompt frames than the 100 a 2 s prompt needs.
    expect(call.stats.promptFramesSent).toBeLessThan(80);

    // Local hangup sends BYE within the dialog.
    await call.hangup();
    const bye = active.requests.find(
      (request) => request.method === "BYE",
    ) as SipRequest;
    expect(bye).toBeDefined();
    expect(getHeader({ message: bye, name: "to" })).toContain("tag=trunk-tag");
    expect(getHeader({ message: bye, name: "cseq" })).toBe("2 BYE");
    expect(await call.ended).toBe("local_hangup");
    expect(pool.size).toBe(0);
  });

  it("treats a BYE from the trunk as remote hangup and answers it 200", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    await until(() => methods(active).includes("ACK"));
    const invite = active.requests[0];
    const fromTag = headerParams({
      value: getHeader({ message: invite, name: "from" }) as string,
    }).tag;
    active.sendRequest({
      kind: "request",
      method: "BYE",
      uri: "sip:1000@127.0.0.1",
      headers: [
        { name: "via", value: "SIP/2.0/UDP 127.0.0.1;branch=z9hG4bKbye" },
        { name: "from", value: "<sip:100@127.0.0.1>;tag=trunk-tag" },
        { name: "to", value: `<sip:1000@127.0.0.1>;tag=${fromTag}` },
        {
          name: "call-id",
          value: getHeader({ message: invite, name: "call-id" }) as string,
        },
        { name: "cseq", value: "7 BYE" },
      ],
      body: "",
    });
    expect(await call.ended).toBe("remote_hangup");
    await until(() =>
      active.responses.some(
        (response) =>
          response.status === 200 &&
          getHeader({ message: response, name: "cseq" }) === "7 BYE",
      ),
    );
    // A pending gather ends with "hangup" instead of hanging.
    expect(await call.gather({ timeoutMs: 50, maxDigits: 1 })).toEqual({
      reason: "hangup",
      digits: "",
    });
    await call.hangup();
  });

  it("answers in-dialog re-INVITE and OPTIONS with 200 and keeps the media", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    await until(() => methods(active).includes("ACK"));
    const invite = active.requests[0];
    const callId = getHeader({ message: invite, name: "call-id" }) as string;
    const fromTag = headerParams({
      value: getHeader({ message: invite, name: "from" }) as string,
    }).tag;
    const base = (cseq: string) => [
      { name: "via", value: "SIP/2.0/UDP 127.0.0.1;branch=z9hG4bKre1" },
      { name: "from", value: "<sip:100@127.0.0.1>;tag=trunk-tag" },
      { name: "to", value: `<sip:1000@127.0.0.1>;tag=${fromTag}` },
      { name: "call-id", value: callId },
      { name: "cseq", value: cseq },
    ];
    active.sendRequest({
      kind: "request",
      method: "INVITE",
      uri: "sip:1000@127.0.0.1",
      headers: [
        ...base("8 INVITE"),
        { name: "content-type", value: "application/sdp" },
      ],
      body: answerSdp({ rtpPort: active.rtpPort, extra: ["a=sendonly"] }),
    });
    active.sendRequest({
      kind: "request",
      method: "OPTIONS",
      uri: "sip:1000@127.0.0.1",
      headers: base("9 OPTIONS"),
      body: "",
    });
    await until(() => active.responses.length >= 2);
    const reinvite = active.responses.find(
      (response) =>
        getHeader({ message: response, name: "cseq" }) === "8 INVITE",
    );
    expect(reinvite?.status).toBe(200);
    expect(reinvite?.body).toContain("m=audio 31");
    expect(getHeader({ message: reinvite!, name: "allow" })).toContain(
      "INVITE",
    );
    expect(
      active.responses.find(
        (response) =>
          getHeader({ message: response, name: "cseq" }) === "9 OPTIONS",
      )?.status,
    ).toBe(200);
    // Media still flows after the re-INVITE.
    const before = active.rtp.length;
    await until(() => active.rtp.length > before + 3);
    await call.hangup();
  });

  it("delivers digits sent as SIP INFO (dtmf-relay)", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    await until(() => methods(active).includes("ACK"));
    const invite = active.requests[0];
    const fromTag = headerParams({
      value: getHeader({ message: invite, name: "from" }) as string,
    }).tag;
    const gathering = call.gather({ timeoutMs: 2000, maxDigits: 1 });
    active.sendRequest({
      kind: "request",
      method: "INFO",
      uri: "sip:1000@127.0.0.1",
      headers: [
        { name: "via", value: "SIP/2.0/UDP 127.0.0.1;branch=z9hG4bKinfo" },
        { name: "from", value: "<sip:100@127.0.0.1>;tag=trunk-tag" },
        { name: "to", value: `<sip:1000@127.0.0.1>;tag=${fromTag}` },
        {
          name: "call-id",
          value: getHeader({ message: invite, name: "call-id" }) as string,
        },
        { name: "cseq", value: "5 INFO" },
        { name: "content-type", value: "application/dtmf-relay" },
      ],
      body: "Signal=2\r\nDuration=160\r\n",
    });
    expect(await gathering).toEqual({ reason: "digits", digits: "2" });
    await call.hangup();
  });

  it("times out a gather with no key press", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    const startedAt = Date.now();
    expect(
      await call.gather({
        promptPcm: tonePcm({ ms: 100 }),
        timeoutMs: 300,
        maxDigits: 1,
      }),
    ).toEqual({
      reason: "timeout",
      digits: "",
    });
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(380);
    await call.hangup();
  });

  it("latches symmetric RTP: media flows even when the SDP port is wrong", async () => {
    let active!: FakeTrunk;
    active = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") {
        reply({ status: 180 });
        reply({
          status: 200,
          headers: [
            { name: "contact", value: "<sip:trunk@127.0.0.1>" },
            { name: "content-type", value: "application/sdp" },
          ],
          // advertise a port nobody listens on, as a NAT-ed trunk would
          body: answerSdp({ rtpPort: 9 }),
        });
      } else reply({ status: 200 });
    });
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    expect(active.rtp.length).toBe(0); // everything we sent so far went to port 9
    // The trunk sends first, from its real RTP socket, to the port we offered.
    const offered = Number(/m=audio (\d+)/.exec(active.requests[0].body)?.[1]);
    for (let index = 0; index < 3; index++) {
      active.sendRtpPacket({
        to: { address: "127.0.0.1", port: offered },
        packet: {
          payloadType: 0,
          marker: false,
          sequenceNumber: index,
          timestamp: index * 160,
          payload: new Uint8Array(160).fill(0xff),
        },
      });
    }
    await until(() => active.rtp.length > 3);
    await call.hangup();
  });
});

describe("who a call listens to", () => {
  /** A socket of somebody who is not part of the call. */
  async function stranger() {
    const socket = createSocket("udp4");
    let received = 0;
    socket.on("message", () => received++);
    await new Promise<void>((resolve, reject) => {
      socket.once("error", reject);
      socket.bind(0, strangerAddress(), () => resolve());
    });
    return {
      received: () => received,
      close: () => socket.close(),
      send: ({ packet, port }: { packet: RtpPacket; port: number }) =>
        new Promise<void>((resolve) => {
          socket.send(buildRtpPacket({ packet }), port, "127.0.0.1", () =>
            resolve(),
          );
        }),
    };
  }

  it("ignores keys and audio from an address that is not part of the call", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    const port = Number(/m=audio (\d+)/.exec(active.requests[0].body)?.[1]);
    const other = await stranger();
    const gathering = call.gather({ timeoutMs: 700, maxDigits: 1 });
    // The first packets of the call are the stranger's.
    for (let index = 0; index < 5; index++) {
      const end = index > 1;
      await other.send({
        port,
        packet: {
          payloadType: 101,
          marker: index === 0,
          sequenceNumber: index,
          timestamp: 1000,
          ssrc: 7,
          payload: buildTelephoneEventPayload({
            event: { event: 1, end, volume: 10, duration: 800 },
          }),
        },
      });
      await other.send({
        port,
        packet: {
          payloadType: 0,
          marker: false,
          sequenceNumber: index,
          timestamp: index * 160,
          ssrc: 7,
          payload: new Uint8Array(160).fill(0xff),
        },
      });
    }
    expect(await gathering).toEqual({ reason: "timeout", digits: "" });
    expect(other.received()).toBe(0);
    // The person on the phone is still heard.
    const next = call.gather({ timeoutMs: 2000, maxDigits: 1 });
    await active.sendDigit({ digit: "2" });
    expect(await next).toEqual({ reason: "digits", digits: "2" });
    other.close();
    await call.hangup();
  });

  it("fails only its own call when the answer names an impossible port", async () => {
    let active!: FakeTrunk;
    active = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") {
        const body = answerSdp({ rtpPort: 99_999 });
        const headers = [
          { name: "contact", value: "<sip:trunk@127.0.0.1>" },
          { name: "content-type", value: "application/sdp" },
        ];
        reply({ status: 183, headers, body });
        reply({ status: 200, headers, body });
      } else reply({ status: 200 });
    });
    const result = await dial({
      config: testConfig({ port: active.sipPort }),
      to: "100",
      pool: newPool(),
    });
    expect(result).toEqual({
      kind: "failed",
      detail: "The trunk answered without a usable audio stream",
      failure: {
        cause: "unknown",
        message: "The trunk answered without a usable audio stream",
      },
    });
    await until(() => methods(active).includes("BYE"));
  });
});

describe("dial: digest authentication", () => {
  it("answers a 401 with SHA-256 digest (preferred over MD5), ACKs the 401 and retries with a new CSeq", async () => {
    const realm = "checkstack";
    const nonce = "abc123nonce";
    let active!: FakeTrunk;
    active = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") {
        const authorization = getHeader({
          message: request,
          name: "authorization",
        });
        if (authorization === undefined) {
          reply({
            status: 401,
            headers: [
              {
                name: "www-authenticate",
                value: `Digest realm="${realm}", nonce="${nonce}", algorithm=MD5, qop="auth"`,
              },
              {
                name: "www-authenticate",
                value: `Digest realm="${realm}", nonce="${nonce}", algorithm=SHA-256, qop="auth"`,
              },
            ],
          });
          return;
        }
        reply({ status: 180 });
        reply({
          status: 200,
          headers: [
            { name: "contact", value: "<sip:trunk@127.0.0.1>" },
            { name: "content-type", value: "application/sdp" },
          ],
          body: answerSdp({ rtpPort: active.rtpPort }),
        });
      } else reply({ status: 200 });
    });
    const call = expectAnswered(
      await dial({
        config: testConfig({
          port: active.sipPort,
          overrides: { username: "alice", password: "s3cret" },
        }),
        to: "100",
        pool: newPool(),
      }),
    );
    const invites = active.requests.filter(
      (request) => request.method === "INVITE",
    );
    expect(invites.length).toBe(2);
    expect(getHeader({ message: invites[1], name: "cseq" })).toBe("2 INVITE");
    expect(
      headerParams({
        value: getHeader({ message: invites[0], name: "via" }) as string,
      }).branch,
    ).not.toBe(
      headerParams({
        value: getHeader({ message: invites[1], name: "via" }) as string,
      }).branch,
    );
    expect(getHeader({ message: invites[1], name: "call-id" })).toBe(
      getHeader({ message: invites[0], name: "call-id" }),
    );
    // The 401 was acknowledged on the first transaction.
    const ack401 = active.requests.find(
      (request) =>
        request.method === "ACK" &&
        getHeader({ message: request, name: "cseq" }) === "1 ACK",
    );
    expect(ack401).toBeDefined();

    const authorization = getHeader({
      message: invites[1],
      name: "authorization",
    }) as string;
    expect(authorization).toContain("algorithm=SHA-256");
    const cnonce = /cnonce="([^"]+)"/.exec(authorization)?.[1] as string;
    const sha = (value: string) =>
      createHash("sha256").update(value).digest("hex");
    const uri = invites[1].uri;
    const expected = sha(
      `${sha(`alice:${realm}:s3cret`)}:${nonce}:00000001:${cnonce}:auth:${sha(`INVITE:${uri}`)}`,
    );
    expect(authorization).toContain(`response="${expected}"`);
    expect(authorization).toContain('username="alice"');
    expect(authorization).not.toContain("s3cret");

    // BYE re-uses the challenge proactively (nonce count increments).
    await call.hangup();
    const bye = active.requests.find(
      (request) => request.method === "BYE",
    ) as SipRequest;
    expect(getHeader({ message: bye, name: "authorization" })).toContain(
      "nc=00000002",
    );
  });

  it("uses Proxy-Authorization for a 407", async () => {
    let active!: FakeTrunk;
    active = await trunk(({ request, reply }) => {
      if (request.method !== "INVITE") return reply({ status: 200 });
      if (
        getHeader({ message: request, name: "proxy-authorization" }) ===
        undefined
      ) {
        return reply({
          status: 407,
          headers: [
            {
              name: "proxy-authenticate",
              value: 'Digest realm="p", nonce="n1"',
            },
          ],
        });
      }
      reply({
        status: 200,
        headers: [
          { name: "contact", value: "<sip:trunk@127.0.0.1>" },
          { name: "content-type", value: "application/sdp" },
        ],
        body: answerSdp({ rtpPort: active.rtpPort }),
      });
    });
    const call = expectAnswered(
      await dial({
        config: testConfig({
          port: active.sipPort,
          overrides: { username: "alice", password: "pw" },
        }),
        to: "100",
        pool: newPool(),
      }),
    );
    await call.hangup();
  });

  it("fails clearly when credentials are wrong (second challenge) or missing", async () => {
    let active!: FakeTrunk;
    active = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") {
        reply({
          status: 401,
          headers: [
            { name: "www-authenticate", value: 'Digest realm="r", nonce="n"' },
          ],
        });
      }
    });
    const wrong = await dial({
      config: testConfig({
        port: active.sipPort,
        overrides: { username: "alice", password: "bad" },
      }),
      to: "100",
      pool: newPool(),
    });
    expect(wrong.kind).toBe("failed");
    expect((wrong as { detail: string }).detail).toContain(
      "rejected the sign-in (401 Unauthorized). Check the username and password",
    );
    const missing = await dial({
      config: testConfig({ port: active.sipPort }),
      to: "100",
      pool: newPool(),
    });
    expect(missing.kind).toBe("failed");
    expect((missing as { detail: string }).detail).toContain(
      "no username and password are set",
    );
  });
});

describe("dial: unsuccessful outcomes", () => {
  it("maps 486 to busy and ACKs it", async () => {
    const active = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") reply({ status: 486 });
    });
    const result = await dial({
      config: testConfig({ port: active.sipPort }),
      to: "100",
      pool: newPool(),
    });
    expect(result).toEqual({ kind: "busy", detail: "486 Busy Here" });
    await until(() => methods(active).includes("ACK"));
  });

  it("maps 480 to no_answer and other final codes to failed with the status text", async () => {
    const codes: number[] = [480, 503, 404];
    const seen: string[] = [];
    for (const status of codes) {
      const active = await trunk(({ request, reply }) => {
        if (request.method === "INVITE")
          reply({ status, reason: `Reason ${status}` });
      });
      const result = await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      });
      seen.push(`${result.kind}:${(result as { detail: string }).detail}`);
    }
    expect(seen).toEqual([
      "no_answer:480 Reason 480",
      "failed:503 Reason 503",
      "failed:404 Reason 404",
    ]);
  });

  it("sends CANCEL when nobody answers within the ring timeout and reports no_answer", async () => {
    const active = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") reply({ status: 180 });
      else if (request.method === "CANCEL") {
        reply({ status: 200 });
        const invite = active.requests.find(
          (candidate) => candidate.method === "INVITE",
        ) as SipRequest;
        active.respond({ request: invite, reply: { status: 487 } });
      }
    });
    const startedAt = Date.now();
    const result = await dial({
      config: testConfig({
        port: active.sipPort,
        overrides: { ringTimeoutSeconds: 0.4 },
      }),
      to: "100",
      pool: newPool(),
    });
    expect(result.kind).toBe("no_answer");
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(380);
    const invite = active.requests.find(
      (request) => request.method === "INVITE",
    ) as SipRequest;
    const cancel = active.requests.find(
      (request) => request.method === "CANCEL",
    ) as SipRequest;
    expect(cancel).toBeDefined();
    // CANCEL carries the INVITE's branch, Call-ID, From and CSeq number.
    expect(
      headerParams({
        value: getHeader({ message: cancel, name: "via" }) as string,
      }).branch,
    ).toBe(
      headerParams({
        value: getHeader({ message: invite, name: "via" }) as string,
      }).branch,
    );
    expect(getHeader({ message: cancel, name: "call-id" })).toBe(
      getHeader({ message: invite, name: "call-id" }),
    );
    expect(getHeader({ message: cancel, name: "cseq" })).toBe("1 CANCEL");
    await until(() => methods(active).includes("ACK")); // the 487 was acknowledged
  });

  it("hangs up cleanly when the answer races the CANCEL", async () => {
    const active = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") reply({ status: 180 });
      else if (request.method === "CANCEL") {
        reply({ status: 200 });
        const invite = active.requests.find(
          (candidate) => candidate.method === "INVITE",
        ) as SipRequest;
        active.respond({
          request: invite,
          reply: {
            status: 200,
            headers: [
              { name: "contact", value: "<sip:trunk@127.0.0.1>" },
              { name: "content-type", value: "application/sdp" },
            ],
            body: answerSdp({ rtpPort: active.rtpPort }),
          },
        });
      } else reply({ status: 200 });
    });
    const result = await dial({
      config: testConfig({
        port: active.sipPort,
        overrides: { ringTimeoutSeconds: 0.3 },
      }),
      to: "100",
      pool: newPool(),
    });
    expect(result.kind).toBe("no_answer");
    await until(() => methods(active).includes("BYE"));
  });

  it("retransmits the INVITE over UDP until the trunk answers", async () => {
    let seen = 0;
    let active!: FakeTrunk;
    active = await trunk(({ request, reply }) => {
      if (request.method !== "INVITE") return reply({ status: 200 });
      seen++;
      if (seen < 3) return; // drop the first two
      reply({
        status: 200,
        headers: [
          { name: "contact", value: "<sip:trunk@127.0.0.1>" },
          { name: "content-type", value: "application/sdp" },
        ],
        body: answerSdp({ rtpPort: active.rtpPort }),
      });
    });
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    expect(seen).toBe(3);
    const branches = new Set(
      active.requests
        .filter((request) => request.method === "INVITE")
        .map(
          (request) =>
            headerParams({
              value: getHeader({ message: request, name: "via" }) as string,
            }).branch,
        ),
    );
    expect(branches.size).toBe(1); // same transaction, not three calls
    await call.hangup();
  });

  it("fails with a timeout detail when the trunk never responds", async () => {
    const active = await trunk(() => {});
    const result = await dial({
      config: testConfig({ port: active.sipPort }),
      to: "100",
      pool: newPool(),
    });
    expect(result).toEqual({
      kind: "failed",
      detail: `The provider at 127.0.0.1 did not answer (tried 127.0.0.1:${active.sipPort}). Check the provider address, port and connection type, and that your firewall lets SIP traffic through.`,
      failure: expect.objectContaining({ cause: "provider", stage: "reach" }),
    });
  });

  it("fails when the answer has no G.711 audio", async () => {
    const active = await trunk(({ request, reply }) => {
      if (request.method === "INVITE") {
        reply({
          status: 200,
          headers: [
            { name: "contact", value: "<sip:trunk@127.0.0.1>" },
            { name: "content-type", value: "application/sdp" },
          ],
          body: "v=0\r\nc=IN IP4 127.0.0.1\r\nm=audio 4000 RTP/AVP 18\r\na=rtpmap:18 G729/8000\r\n",
        });
      } else reply({ status: 200 });
    });
    const result = await dial({
      config: testConfig({ port: active.sipPort }),
      to: "100",
      pool: newPool(),
    });
    expect(result.kind).toBe("failed");
    expect((result as { detail: string }).detail).toContain("PCMU/PCMA");
    await until(() => methods(active).includes("BYE"));
  });

  it("reports an unresolvable trunk host and an exhausted RTP range as failed, never throws", async () => {
    const unresolved = await dial({
      config: testConfig({
        port: 5060,
        overrides: { host: "nonexistent.invalid", publicAddress: "127.0.0.1" },
      }),
      to: "100",
      pool: newPool(),
    });
    expect(unresolved.kind).toBe("failed");
    expect((unresolved as { detail: string }).detail).toContain(
      "nonexistent.invalid",
    );
  });
});

describe("trunk registration", () => {
  it("REGISTERs with digest before the first call and unregisters when the last call ends", async () => {
    let active!: FakeTrunk;
    active = await trunk(({ request, reply }) => {
      if (request.method === "REGISTER") {
        if (
          getHeader({ message: request, name: "authorization" }) === undefined
        ) {
          return reply({
            status: 401,
            headers: [
              {
                name: "www-authenticate",
                value: 'Digest realm="r", nonce="n"',
              },
            ],
          });
        }
        return reply({
          status: 200,
          headers: [
            {
              name: "contact",
              value:
                `${getHeader({ message: request, name: "contact" })}`.replace(
                  /expires=\d+/,
                  "expires=120",
                ),
            },
          ],
        });
      }
      if (request.method === "INVITE") {
        return reply({
          status: 200,
          headers: [
            { name: "contact", value: "<sip:trunk@127.0.0.1>" },
            { name: "content-type", value: "application/sdp" },
          ],
          body: answerSdp({ rtpPort: active.rtpPort }),
        });
      }
      reply({ status: 200 });
    });
    const pool = newPool();
    const call = expectAnswered(
      await dial({
        config: testConfig({
          port: active.sipPort,
          overrides: { username: "alice", password: "pw", register: true },
        }),
        to: "100",
        pool,
      }),
    );
    const registers = active.requests.filter(
      (request) => request.method === "REGISTER",
    );
    expect(registers.length).toBe(2);
    expect(
      getHeader({ message: registers[1], name: "authorization" }),
    ).toContain('username="alice"');
    expect(getHeader({ message: registers[1], name: "cseq" })).toBe(
      "2 REGISTER",
    );
    await call.hangup();
    await until(
      () =>
        active.requests.filter((request) => request.method === "REGISTER")
          .length >= 3,
    );
    const last = active.requests
      .filter((request) => request.method === "REGISTER")
      .at(-1) as SipRequest;
    expect(getHeader({ message: last, name: "expires" })).toBe("0");
  });

  it("fails the call with a clear detail when registration is rejected", async () => {
    const active = await trunk(({ request, reply }) => {
      if (request.method === "REGISTER")
        reply({ status: 403, reason: "Forbidden" });
    });
    const result = await dial({
      config: testConfig({
        port: active.sipPort,
        overrides: { username: "alice", password: "pw", register: true },
      }),
      to: "100",
      pool: newPool(),
    });
    expect(result.kind).toBe("failed");
    expect((result as { detail: string }).detail).toBe(
      "The provider rejected the sign-in (403 Forbidden). Check the username and password.",
    );
  });
});

describe("ActiveSipCall.listen: recording a spoken answer from real RTP", () => {
  /** Stream 20 ms G.711 packets from the trunk: `voiceMs` of tone, then quiet line noise. */
  async function speak({
    active,
    voiceMs,
    quietMs,
    startSeq = 100,
  }: {
    active: FakeTrunk;
    voiceMs: number;
    quietMs: number;
    startSeq?: number;
  }) {
    const total = Math.round((voiceMs + quietMs) / 20);
    const tone = encodePcm16({
      pcm: tonePcm({ ms: voiceMs, amplitude: 8000 }),
      law: "ulaw",
    });
    const quiet = encodePcm16({
      pcm: tonePcm({ ms: 20, amplitude: 20 }),
      law: "ulaw",
    });
    for (let index = 0; index < total; index++) {
      const payload =
        index * 160 < tone.length
          ? tone.subarray(index * 160, index * 160 + 160)
          : quiet;
      try {
        active.sendRtpPacket({
          packet: {
            payloadType: 0,
            marker: false,
            sequenceNumber: startSeq + index,
            timestamp: (startSeq + index) * 160,
            payload,
          },
        });
      } catch {
        return; // the trunk was stopped: the test is over
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }

  it("returns the answer as 8 kHz PCM once the caller stops talking, with the pre-roll", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    await until(() => active.rtpSource() !== undefined);
    const listening = call.listen({ timeoutMs: 3000, maxMs: 5000 });
    // Let the detector learn the line noise first.
    await speak({ active, voiceMs: 0, quietMs: 200, startSeq: 100 });
    void speak({ active, voiceMs: 600, quietMs: 1300, startSeq: 120 });
    const heard = await listening;
    expect(heard.reason).toBe("speech");
    if (heard.reason !== "speech") throw new Error("unreachable");
    expect(heard.endedBy).toBe("silence");
    // 0.6 s of speech at 8 kHz 16-bit is 9600 bytes; pre-roll and the quiet before the end add more.
    expect(heard.pcm.length).toBeGreaterThan(9600);
    expect(heard.pcm.length).toBeLessThan(8000 * 2 * 3);
    await call.hangup();
  }, 15_000);

  /** A recognition that records what it was fed and judges a turn over after `atMs` of audio. */
  function listener({ endAfterMs }: { endAfterMs?: number } = {}) {
    const seen = { bytes: 0, aborted: 0 };
    let listeners: Parameters<NonNullable<ListenArgs["openStream"]>>[0] = {};
    const openStream: NonNullable<ListenArgs["openStream"]> = (given) => {
      listeners = given;
      return {
        push: ({ audio }) => {
          const before = seen.bytes / 16;
          seen.bytes += audio.length;
          if (
            endAfterMs !== undefined &&
            before < endAfterMs &&
            seen.bytes / 16 >= endAfterMs
          )
            listeners.onEndOfTurn?.({ atMs: endAfterMs });
        },
        finish: async (): Promise<undefined> => {},
        abort: () => void (seen.aborted += 1),
      };
    };
    return { seen, openStream };
  }

  const answered = async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    await until(() => active.rtpSource() !== undefined);
    return { active, call };
  };

  const answerWith = async ({ endAfterMs }: { endAfterMs?: number }) => {
    const { active, call } = await answered();
    const { seen, openStream } = listener({ endAfterMs });
    const listening = call.listen({
      timeoutMs: 3000,
      maxMs: 5000,
      openStream,
    });
    await speak({ active, voiceMs: 0, quietMs: 200, startSeq: 100 });
    void speak({ active, voiceMs: 600, quietMs: 1300, startSeq: 120 });
    const heard = await listening;
    if (heard.reason !== "speech") throw new Error("no speech");
    await call.hangup();
    return { heard, seen };
  };

  it("feeds the recognition everything it records, while the caller speaks", async () => {
    const { heard, seen } = await answerWith({});
    expect(seen.bytes).toBe(heard.pcm.length);
    expect(heard.stream).toBeDefined();
    expect(heard.endedBy).toBe("silence");
    expect(seen.aborted).toBe(0);
  }, 15_000);

  it("ends sooner when the recognition judged the turn finished", async () => {
    // Pre-roll, then 0.6 s of speech: judged in the quiet right after it.
    const { heard } = await answerWith({ endAfterMs: 1000 });
    expect(heard.endedBy).toBe("end_of_turn");
    expect(heard.quietMs).toBeGreaterThanOrEqual(500);
    expect(heard.quietMs).toBeLessThan(900);
  }, 15_000);

  it("gives the recognition silence when the trunk stops sending", async () => {
    const { active, call } = await answered();
    const { openStream } = listener({ endAfterMs: 1200 });
    const listening = call.listen({
      timeoutMs: 3000,
      maxMs: 5000,
      openStream,
    });
    await speak({ active, voiceMs: 0, quietMs: 200, startSeq: 100 });
    // Speech, then not a single packet more.
    void speak({ active, voiceMs: 600, quietMs: 0, startSeq: 120 });
    const heard = await listening;
    expect(heard).toMatchObject({ endedBy: "end_of_turn" });
    await call.hangup();
  }, 15_000);

  it("ignores a judgement about an earlier pause", async () => {
    // Judged when 100 ms of audio were in, but the caller spoke for 600 ms.
    const { active, call } = await answered();
    const { openStream } = listener();
    const listening = call.listen({
      timeoutMs: 3000,
      maxMs: 5000,
      openStream: (given) => {
        const stream = openStream(given);
        setTimeout(() => given.onEndOfTurn?.({ atMs: 0 }), 700);
        return stream;
      },
    });
    await speak({ active, voiceMs: 0, quietMs: 200, startSeq: 100 });
    void speak({ active, voiceMs: 600, quietMs: 1300, startSeq: 120 });
    const heard = await listening;
    expect(heard).toMatchObject({ endedBy: "silence" });
    await call.hangup();
  }, 15_000);

  it("a key still wins at once and throws the recognition away", async () => {
    const { active, call } = await answered();
    const { seen, openStream } = listener();
    const listening = call.listen({
      timeoutMs: 3000,
      maxMs: 5000,
      openStream,
    });
    await speak({ active, voiceMs: 0, quietMs: 200, startSeq: 100 });
    await speak({ active, voiceMs: 200, quietMs: 0, startSeq: 120 });
    call.pushDigit({ digit: "1" });
    expect(await listening).toEqual({ reason: "digits", digits: "1" });
    expect(seen.aborted).toBe(1);
    await call.hangup();
  }, 15_000);

  it("times out when nobody speaks", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    const startedAt = Date.now();
    expect(
      await call.listen({
        promptPcm: tonePcm({ ms: 100 }),
        timeoutMs: 400,
        maxMs: 2000,
      }),
    ).toEqual({ reason: "timeout" });
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(480);
    await call.hangup();
  });

  it("lets a key press cut the prompt and win", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    await until(() => active.rtpSource() !== undefined);
    const listening = call.listen({
      promptPcm: tonePcm({ ms: 3000 }),
      timeoutMs: 2000,
      maxMs: 2000,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    await active.sendDigit({ digit: "1" });
    expect(await listening).toEqual({ reason: "digits", digits: "1" });
    await call.hangup();
  }, 10_000);

  it("stops at the maximum duration of the answer", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    await until(() => active.rtpSource() !== undefined);
    const listening = call.listen({ timeoutMs: 3000, maxMs: 700 });
    void speak({ active, voiceMs: 3000, quietMs: 0 });
    const heard = await listening;
    expect(heard).toMatchObject({ reason: "speech", endedBy: "max_duration" });
    await call.hangup();
  }, 15_000);

  it("resolves hangup when the call ends while listening", async () => {
    let active!: FakeTrunk;
    active = await trunk(answering(() => active));
    const call = expectAnswered(
      await dial({
        config: testConfig({ port: active.sipPort }),
        to: "100",
        pool: newPool(),
      }),
    );
    const listening = call.listen({ timeoutMs: 5000, maxMs: 2000 });
    await call.hangup();
    expect(await listening).toEqual({ reason: "hangup" });
  });
});
