import { createSocket } from "node:dgram";
import { afterEach, describe, expect, it } from "bun:test";
import { strangerAddress } from "../test-support/stranger-address";
import { buildRtpPacket } from "./packet";
import { RtpSession } from "./session";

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
