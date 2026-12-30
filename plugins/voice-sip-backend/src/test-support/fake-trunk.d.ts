import { type SipHeader, type SipRequest, type SipResponse } from "../sip/message";
import { type RtpPacket } from "../rtp/packet";
export interface ReplyArgs {
    status: number;
    reason?: string;
    headers?: SipHeader[];
    body?: string;
    toTag?: string;
}
export interface RequestContext {
    request: SipRequest;
    /** Index of this request among all requests received so far. */
    index: number;
    reply: (args: ReplyArgs) => void;
}
export interface FakeTrunk {
    sipPort: number;
    rtpPort: number;
    readonly requests: SipRequest[];
    readonly responses: SipResponse[];
    readonly rtp: RtpPacket[];
    /** Where our RTP packets came from (the provider's RTP socket). */
    rtpSource: () => {
        address: string;
        port: number;
    } | undefined;
    /** Send a request to the last seen SIP source (the provider). */
    sendRequest: (message: SipRequest) => void;
    sendRtpPacket: (args: {
        packet: Omit<RtpPacket, "ssrc"> & {
            ssrc?: number;
        };
        to?: {
            address: string;
            port: number;
        };
    }) => void;
    /** Answer a previously received request (e.g. a late 487 for the INVITE). */
    respond: (args: {
        request: SipRequest;
        reply: ReplyArgs;
    }) => void;
    /** Send an RFC 4733 key press: start packets, then the end packet three times. */
    sendDigit: (args: {
        digit: string;
        payloadType?: number;
        timestamp?: number;
    }) => Promise<void>;
    stop: () => Promise<void>;
}
export declare function answerSdp({ rtpPort, extra, }: {
    rtpPort: number;
    extra?: string[];
}): string;
export declare function startFakeTrunk({ onRequest, }: {
    onRequest: (context: RequestContext) => void;
}): Promise<FakeTrunk>;
