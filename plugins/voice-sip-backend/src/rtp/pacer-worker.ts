/**
 * The thread of one RTP session: it owns the UDP socket and the send clock, so
 * audio keeps its pace while the main thread is busy (speech synthesis, the
 * database, anything else in the server). What it receives is handed to the
 * main thread, which decides everything about it. It ends with `close`.
 */
import { randomBytes } from "node:crypto";
import { createSocket, type Socket } from "node:dgram";
import { buildRtpPacket } from "./packet";
import { PacedStream } from "./pacer";
import {
  SENT_PACKETS,
  SENT_PROMPT_FRAMES,
  type FromPacer,
  type ToPacer,
} from "./pacer-protocol";

declare const self: Worker;

const post = (message: FromPacer) => self.postMessage(message);

let socket: Socket | undefined;
let counters: Int32Array | undefined;
let remote: { address: string; port: number } | undefined;
let payloadType = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const stream = new PacedStream({
  sequenceNumber: randomBytes(2).readUInt16BE(0),
  timestamp: randomBytes(4).readUInt32BE(0),
  onDone: ({ id }) => post({ type: "done", id }),
});
const ssrc = randomBytes(4).readUInt32BE(0);

function tick(): void {
  for (const frame of stream.due({ nowMs: performance.now() })) {
    if (frame.prompt && counters) Atomics.add(counters, SENT_PROMPT_FRAMES, 1);
    if (!remote || !socket) continue;
    const packet = buildRtpPacket({
      packet: {
        payloadType,
        marker: frame.marker,
        sequenceNumber: frame.sequenceNumber,
        timestamp: frame.timestamp,
        ssrc,
        payload: frame.payload,
      },
    });
    try {
      socket.send(packet, remote.port, remote.address, () => {});
    } catch {
      // A packet that cannot be sent is a lost packet, never the end of the call.
    }
    if (counters) Atomics.add(counters, SENT_PACKETS, 1);
  }
  const nowMs = performance.now();
  timer = setTimeout(tick, Math.max(0, stream.dueAt({ nowMs }) - nowMs));
}

async function bind({
  family,
  address,
  ports,
}: Extract<ToPacer, { type: "bind" }>): Promise<number | undefined> {
  for (const port of ports) {
    const candidate = createSocket(family === 6 ? "udp6" : "udp4");
    try {
      await new Promise<void>((resolve, reject) => {
        candidate.once("error", reject);
        candidate.bind(port, address, () => {
          candidate.off("error", reject);
          resolve();
        });
      });
    } catch {
      candidate.close();
      continue;
    }
    socket = candidate;
    candidate.on("message", (data, info) =>
      post({
        type: "datagram",
        data: new Uint8Array(data),
        address: info.address,
        port: info.port,
      }),
    );
    // A late ICMP unreachable must not end the thread.
    candidate.on("error", () => {});
    return port;
  }
  return undefined;
}

self.addEventListener("message", (event: MessageEvent<ToPacer>) => {
  const message = event.data;
  switch (message.type) {
    case "bind": {
      counters = new Int32Array(message.counters);
      void bind(message).then((port) => post({ type: "bound", port }));
      break;
    }
    case "start": {
      if (timer === undefined) tick();
      break;
    }
    case "media": {
      if (message.remote) remote = message.remote;
      payloadType = message.payloadType;
      stream.setLaw({ law: message.law });
      break;
    }
    case "play": {
      stream.play(message);
      break;
    }
    case "stop": {
      stream.stop();
      break;
    }
    case "fade": {
      stream.fadeOut(message);
      break;
    }
    case "close": {
      if (timer !== undefined) clearTimeout(timer);
      const closed = () => post({ type: "closed" });
      if (socket) socket.close(closed);
      else closed();
      break;
    }
  }
});
