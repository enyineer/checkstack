import { createSocket } from "node:dgram";
import { afterEach, describe, expect, it } from "bun:test";
import { strangerAddress } from "../test-support/stranger-address";
import { buildRtpPacket } from "./packet";
import { RtpSession } from "./session";
import { buildTelephoneEventPayload } from "./telephone-event";

const closers: Array<() => void> = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

async function sender({ address }: { address: string }) {
  const socket = createSocket("udp4");
  closers.push(() => socket.close());
  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(0, address, () => resolve());
  });
  let sequenceNumber = 0;
  return ({ port }: { port: number }) =>
    new Promise<void>((resolve) => {
      const packet = buildRtpPacket({
        packet: {
          payloadType: 0,
          marker: false,
          sequenceNumber: sequenceNumber++,
          timestamp: sequenceNumber * 160,
          ssrc: 7,
          payload: new Uint8Array(160).fill(0xff),
        },
      });
      socket.send(packet, port, "127.0.0.1", () => resolve());
    });
}

describe("a media address given as a host name", () => {
  it("hears the host behind the name, and still nobody else", async () => {
    const session = await RtpSession.open({
      portRange: { min: 41_000, max: 41_200 },
      signalingAddress: "192.0.2.1",
    });
    closers.push(() => session.close());
    session.configure({
      remote: { address: "localhost", port: 9 },
      law: "ulaw",
      audioPayloadType: 0,
    });
    const stranger = await sender({ address: strangerAddress() });
    const callee = await sender({ address: "127.0.0.1" });
    for (let round = 0; round < 5; round++)
      await stranger({ port: session.localPort });
    await Bun.sleep(50);
    expect(session.stats.packetsReceived).toBe(0);

    const deadline = Date.now() + 5000;
    while (session.stats.packetsReceived === 0 && Date.now() < deadline) {
      await callee({ port: session.localPort });
      await Bun.sleep(20);
    }
    expect(session.stats.packetsReceived).toBeGreaterThan(0);
    expect(session.remoteEndpoint?.address).toBe("127.0.0.1");
  });
});

/** A socket on loopback that sends RTP packets of one payload type. */
async function peer({ family }: { family: 4 | 6 }) {
  const loopback = family === 6 ? "::1" : "127.0.0.1";
  const socket = createSocket(family === 6 ? "udp6" : "udp4");
  closers.push(() => socket.close());
  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(0, loopback, () => resolve());
  });
  let sequenceNumber = 0;
  return {
    port: socket.address().port,
    send: ({
      port,
      payloadType,
      payload,
      timestamp,
    }: {
      port: number;
      payloadType: number;
      payload: Uint8Array;
      timestamp: number;
    }) =>
      new Promise<void>((resolve) => {
        const packet = buildRtpPacket({
          packet: {
            payloadType,
            marker: false,
            sequenceNumber: sequenceNumber++,
            timestamp,
            ssrc: 9,
            payload,
          },
        });
        socket.send(packet, port, loopback, () => resolve());
      }),
  };
}

const hasIpv6 = await new Promise<boolean>((resolve) => {
  const socket = createSocket("udp6");
  socket.once("error", () => resolve(false));
  socket.bind(0, "::1", () => {
    socket.close();
    resolve(true);
  });
});

describe("media over IPv6", () => {
  it.skipIf(!hasIpv6)("receives from an IPv6 peer, however its address is spelled", async () => {
    const callee = await peer({ family: 6 });
    const session = await RtpSession.open({
      portRange: { min: 41_300, max: 41_500 },
      mediaLocalAddress: "::1",
      signalingAddress: "::1",
    });
    closers.push(() => session.close());
    session.configure({
      remote: { address: "0:0:0:0:0:0:0:1", port: callee.port },
      law: "ulaw",
      audioPayloadType: 0,
    });
    const deadline = Date.now() + 5000;
    while (session.stats.packetsReceived === 0 && Date.now() < deadline) {
      await callee.send({
        port: session.localPort,
        payloadType: 0,
        payload: new Uint8Array(160).fill(0xff),
        timestamp: 160,
      });
      await Bun.sleep(20);
    }
    expect(session.stats.packetsReceived).toBeGreaterThan(0);
  });
});

describe("key presses", () => {
  it.each([101, 96])("are read with payload type %d when the trunk answered 96", async (payloadType) => {
    const callee = await peer({ family: 4 });
    const digits: string[] = [];
    const session = await RtpSession.open({
      portRange: { min: 41_600, max: 41_800 },
      signalingAddress: "127.0.0.1",
      onDigit: ({ digit }) => digits.push(digit),
    });
    closers.push(() => session.close());
    session.configure({
      remote: { address: "127.0.0.1", port: callee.port },
      law: "ulaw",
      audioPayloadType: 0,
      dtmfPayloadType: 96,
    });
    const deadline = Date.now() + 5000;
    while (digits.length === 0 && Date.now() < deadline) {
      await callee.send({
        port: session.localPort,
        payloadType,
        payload: buildTelephoneEventPayload({
          event: { event: 1, end: true, volume: 10, duration: 800 },
        }),
        timestamp: 1600,
      });
      await Bun.sleep(20);
    }
    expect(digits).toEqual(["1"]);
  });
});
