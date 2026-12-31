/**
 * Receives RTP on a thread of its own, so a test can block its main thread and
 * still know when each packet really arrived.
 */
import { createSocket } from "node:dgram";
import { parseRtpPacket } from "../rtp/packet";

declare const self: Worker;

export interface Arrival {
  atMs: number;
  sequenceNumber: number;
  timestamp: number;
  marker: boolean;
}

export type FromReceiver =
  { type: "bound"; port: number } | { type: "arrivals"; arrivals: Arrival[] };

const post = (message: FromReceiver) => self.postMessage(message);
const arrivals: Arrival[] = [];
const socket = createSocket("udp4");
socket.on("message", (data) => {
  const packet = parseRtpPacket({ data });
  if (!packet) return;
  arrivals.push({
    atMs: performance.now(),
    sequenceNumber: packet.sequenceNumber,
    timestamp: packet.timestamp,
    marker: packet.marker,
  });
});
socket.bind(0, "127.0.0.1", () =>
  post({ type: "bound", port: socket.address().port }),
);
self.addEventListener("message", () => post({ type: "arrivals", arrivals }));
