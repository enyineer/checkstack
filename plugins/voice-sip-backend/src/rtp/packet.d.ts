/** RTP packet header (RFC 3550 section 5.1): build and parse. */
export interface RtpPacket {
    payloadType: number;
    marker: boolean;
    sequenceNumber: number;
    timestamp: number;
    ssrc: number;
    payload: Uint8Array;
}
export declare const RTP_HEADER_BYTES = 12;
export declare function buildRtpPacket({ packet }: {
    packet: RtpPacket;
}): Buffer;
/** Parse an RTP packet; returns `undefined` for anything that is not RTP v2. */
export declare function parseRtpPacket({ data, }: {
    data: Uint8Array;
}): RtpPacket | undefined;
