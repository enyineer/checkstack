/**
 * The audio keeps its pace while the main thread is busy, as it is while a
 * sentence is synthesized or anything else in the server does heavy work.
 */
import { afterEach, describe, expect, it } from "bun:test";
import { createSocket } from "node:dgram";
import type { Arrival, FromReceiver } from "../test-support/receiver-worker";
import { RtpSession } from "./session";

const closers: Array<() => void> = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

async function receiver() {
  const worker = new Worker(
    new URL("../test-support/receiver-worker.ts", import.meta.url).href,
  );
  closers.push(() => worker.terminate());
  const next = <T extends FromReceiver["type"]>(type: T) =>
    new Promise<Extract<FromReceiver, { type: T }>>((resolve) => {
      worker.addEventListener(
        "message",
        (event: MessageEvent<Extract<FromReceiver, { type: T }>>) => {
          if (event.data.type === type) resolve(event.data);
        },
      );
    });
  const { port } = await next("bound");
  return {
    port,
    arrivals: async (): Promise<Arrival[]> => {
      const answer = next("arrivals");
      worker.postMessage("report");
      return (await answer).arrivals;
    },
  };
}

function block({ ms }: { ms: number }) {
  const until = performance.now() + ms;
  while (performance.now() < until);
}

describe("pacing", () => {
  it("sends on time and in step while the main thread is blocked", async () => {
    const far = await receiver();
    const session = await RtpSession.open({
      portRange: { min: 41_900, max: 41_990 },
      signalingAddress: "127.0.0.1",
    });
    closers.push(() => session.close());
    session.configure({
      remote: { address: "127.0.0.1", port: far.port },
      law: "ulaw",
      audioPayloadType: 0,
    });
    session.start();
    await Bun.sleep(200);
    block({ ms: 400 });
    await Bun.sleep(200);
    const arrivals = await far.arrivals();
    expect(arrivals.length).toBeGreaterThan(30);
    const gaps = arrivals
      .slice(1)
      .map((packet, index) => packet.atMs - arrivals[index]!.atMs);
    // Well under the block, with room for a slow test machine.
    expect(Math.max(...gaps)).toBeLessThan(200);
    for (const [index, packet] of arrivals.slice(1).entries()) {
      expect((packet.timestamp - arrivals[index]!.timestamp) >>> 0).toBe(160);
      expect(packet.marker).toBe(false);
    }
  });

  it("gives its port back when it is closed", async () => {
    const session = await RtpSession.open({
      portRange: { min: 41_992, max: 41_992 },
      signalingAddress: "127.0.0.1",
    });
    session.start();
    session.close();
    let free = false;
    const deadline = Date.now() + 5000;
    while (!free && Date.now() < deadline) {
      const socket = createSocket("udp4");
      free = await new Promise<boolean>((resolve) => {
        socket.once("error", () => resolve(false));
        socket.bind(41_992, "0.0.0.0", () => resolve(true));
      });
      socket.close();
      if (!free) await Bun.sleep(20);
    }
    expect(free).toBe(true);
  });
});
