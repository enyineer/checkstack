/**
 * An in-process scripted SIP trunk for unit tests: one UDP socket for SIP and
 * one for RTP on 127.0.0.1. Tests drive it request by request; it records
 * everything it receives so assertions can inspect the exact wire behavior.
 *
 * Real-server coverage (Asterisk) lives in `asterisk.it.test.ts`.
 */
import { createSocket, type Socket } from "node:dgram";
import {
  getHeader,
  getHeaders,
  parseSipMessage,
  serializeSipMessage,
  type SipHeader,
  type SipMessage,
  type SipRequest,
  type SipResponse,
} from "../sip/message";
import { buildRtpPacket, parseRtpPacket, type RtpPacket } from "../rtp/packet";
import { buildTelephoneEventPayload } from "../rtp/telephone-event";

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
  rtpSource: () => { address: string; port: number } | undefined;
  /** Send a request to the last seen SIP source (the provider). */
  sendRequest: (message: SipRequest) => void;
  sendRtpPacket: (args: {
    packet: Omit<RtpPacket, "ssrc"> & { ssrc?: number };
    to?: { address: string; port: number };
  }) => void;
  /** Answer a previously received request (e.g. a late 487 for the INVITE). */
  respond: (args: { request: SipRequest; reply: ReplyArgs }) => void;
  /** Send an RFC 4733 key press: start packets, then the end packet three times. */
  sendDigit: (args: {
    digit: string;
    payloadType?: number;
    timestamp?: number;
  }) => Promise<void>;
  stop: () => Promise<void>;
}

const REASONS: Record<number, string> = {
  504: "Server Time-out",
  503: "Service Unavailable",
  502: "Bad Gateway",
  100: "Trying",
  180: "Ringing",
  183: "Session Progress",
  200: "OK",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  423: "Interval Too Brief",
  407: "Proxy Authentication Required",
  486: "Busy Here",
  487: "Request Terminated",
  500: "Server Internal Error",
};

export function answerSdp({
  rtpPort,
  extra = [],
}: {
  rtpPort: number;
  extra?: string[];
}): string {
  return [
    "v=0",
    "o=trunk 1 1 IN IP4 127.0.0.1",
    "s=-",
    "c=IN IP4 127.0.0.1",
    "t=0 0",
    `m=audio ${rtpPort} RTP/AVP 0 101`,
    "a=rtpmap:0 PCMU/8000",
    "a=rtpmap:101 telephone-event/8000",
    "a=fmtp:101 0-15",
    "a=sendrecv",
    ...extra,
    "",
  ].join("\r\n");
}

export async function startFakeTrunk({
  onRequest,
}: {
  onRequest: (context: RequestContext) => void;
}): Promise<FakeTrunk> {
  const sip = createSocket("udp4");
  const rtpSocket = createSocket("udp4");
  const requests: SipRequest[] = [];
  const responses: SipResponse[] = [];
  const rtp: RtpPacket[] = [];
  let sipSource: { address: string; port: number } | undefined;
  let rtpFrom: { address: string; port: number } | undefined;

  const bind = (socket: Socket) =>
    new Promise<number>((resolve) =>
      socket.bind(0, "127.0.0.1", () => resolve(socket.address().port)),
    );
  const sipPort = await bind(sip);
  const rtpPort = await bind(rtpSocket);

  const send = (message: SipMessage) => {
    if (sipSource === undefined) return;
    sip.send(
      serializeSipMessage({ message }),
      sipSource.port,
      sipSource.address,
    );
  };

  const respond = ({
    request,
    args,
  }: {
    request: SipRequest;
    args: ReplyArgs;
  }) => {
    const headers: SipHeader[] = [];
    for (const via of getHeaders({ message: request, name: "via" }))
      headers.push({ name: "via", value: via });
    for (const name of ["from", "to", "call-id", "cseq"]) {
      const value = getHeader({ message: request, name });
      if (value === undefined) continue;
      headers.push({
        name,
        value:
          name === "to" && args.status > 100 && !/;tag=/.test(value)
            ? `${value};tag=${args.toTag ?? "trunk-tag"}`
            : value,
      });
    }
    headers.push(...(args.headers ?? []));
    send({
      kind: "response",
      status: args.status,
      reason: args.reason ?? REASONS[args.status] ?? "Status",
      headers,
      body: args.body ?? "",
    });
  };

  sip.on("message", (data, info) => {
    sipSource = { address: info.address, port: info.port };
    const message = parseSipMessage({ text: data.toString("utf8") });
    if (message.kind === "response") {
      responses.push(message);
      return;
    }
    const index = requests.length;
    requests.push(message);
    onRequest({
      request: message,
      index,
      reply: (args) => respond({ request: message, args }),
    });
  });

  rtpSocket.on("message", (data, info) => {
    rtpFrom = { address: info.address, port: info.port };
    const packet = parseRtpPacket({ data });
    if (packet) rtp.push(packet);
  });

  let sequence = 1;
  let timestamp = 1000;
  const ssrc = 0x12_34_56_78;
  const sendRtpPacket: FakeTrunk["sendRtpPacket"] = ({ packet, to }) => {
    const target = to ?? rtpFrom;
    if (target === undefined) return;
    rtpSocket.send(
      buildRtpPacket({ packet: { ...packet, ssrc: packet.ssrc ?? ssrc } }),
      target.port,
      target.address,
    );
  };

  return {
    sipPort,
    rtpPort,
    requests,
    responses,
    rtp,
    rtpSource: () => rtpFrom,
    sendRequest: (message) => send(message),
    respond: ({ request, reply }) => respond({ request, args: reply }),
    sendRtpPacket,
    sendDigit: async ({ digit, payloadType = 101, timestamp: at }) => {
      const event = "0123456789*#ABCD".indexOf(digit);
      const eventTimestamp = at ?? (timestamp += 8000);
      for (let step = 1; step <= 3; step++) {
        sendRtpPacket({
          packet: {
            payloadType,
            marker: step === 1,
            sequenceNumber: sequence++,
            timestamp: eventTimestamp,
            payload: buildTelephoneEventPayload({
              event: { event, end: false, volume: 10, duration: step * 160 },
            }),
          },
        });
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      for (let repeat = 0; repeat < 3; repeat++) {
        sendRtpPacket({
          packet: {
            payloadType,
            marker: false,
            sequenceNumber: sequence++,
            timestamp: eventTimestamp,
            payload: buildTelephoneEventPayload({
              event: { event, end: true, volume: 10, duration: 640 },
            }),
          },
        });
      }
    },
    stop: async () => {
      await Promise.all([
        new Promise<void>((resolve) => sip.close(() => resolve())),
        new Promise<void>((resolve) => rtpSocket.close(() => resolve())),
      ]);
    },
  };
}
