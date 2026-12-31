/** RTP packet header (RFC 3550 section 5.1): build and parse. */

export interface RtpPacket {
  payloadType: number;
  marker: boolean;
  sequenceNumber: number;
  timestamp: number;
  ssrc: number;
  payload: Uint8Array;
}

export const RTP_HEADER_BYTES = 12;

export function buildRtpPacket({ packet }: { packet: RtpPacket }): Buffer {
  const buffer = Buffer.alloc(RTP_HEADER_BYTES + packet.payload.length);
  buffer[0] = 0x80; // V=2, P=0, X=0, CC=0
  buffer[1] = (packet.marker ? 0x80 : 0) | (packet.payloadType & 0x7F);
  buffer.writeUInt16BE(packet.sequenceNumber & 0xFF_FF, 2);
  buffer.writeUInt32BE(packet.timestamp >>> 0, 4);
  buffer.writeUInt32BE(packet.ssrc >>> 0, 8);
  buffer.set(packet.payload, RTP_HEADER_BYTES);
  return buffer;
}

/** Parse an RTP packet; returns `undefined` for anything that is not RTP v2. */
export function parseRtpPacket({
  data,
}: {
  data: Uint8Array;
}): RtpPacket | undefined {
  if (data.length < RTP_HEADER_BYTES) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const first = data[0];
  if (first >> 6 !== 2) return undefined;
  const padding = (first & 0x20) !== 0;
  const hasExtension = (first & 0x10) !== 0;
  const csrcCount = first & 0x0F;
  let offset = RTP_HEADER_BYTES + csrcCount * 4;
  if (hasExtension) {
    if (data.length < offset + 4) return undefined;
    offset += 4 + view.getUint16(offset + 2) * 4;
  }
  let end = data.length;
  if (padding) {
    const padBytes = data.at(-1) ?? 0;
    if (padBytes === 0 || padBytes > data.length - offset) return undefined;
    end -= padBytes;
  }
  if (offset > end) return undefined;
  return {
    payloadType: data[1] & 0x7F,
    marker: (data[1] & 0x80) !== 0,
    sequenceNumber: view.getUint16(2),
    timestamp: view.getUint32(4),
    ssrc: view.getUint32(8),
    payload: data.subarray(offset, end),
  };
}
