/**
 * Minimal SDP (RFC 4566 / RFC 3264) offer builder and answer parser for one
 * audio stream carrying G.711 plus RFC 4733 telephone-event.
 */
import type { G711Law } from "../rtp/g711";

export const PAYLOAD_PCMU = 0;
export const PAYLOAD_PCMA = 8;
/** Dynamic payload type we offer for telephone-event. */
export const PAYLOAD_TELEPHONE_EVENT = 101;

export interface BuildOfferArgs {
  /** Address advertised in `c=` / `o=` (the public address for NAT). */
  address: string;
  rtpPort: number;
  /** Session id for `o=`; keep stable for the dialog. */
  sessionId: string;
  sessionVersion?: number;
  /** Codec preference order. */
  codecs?: G711Law[];
  /** Direction attribute. */
  direction?: "sendrecv" | "recvonly" | "sendonly" | "inactive";
}

export function buildAudioOffer({
  address,
  rtpPort,
  sessionId,
  sessionVersion = 1,
  codecs = ["ulaw", "alaw"],
  direction = "sendrecv",
}: BuildOfferArgs): string {
  const ipVersion = address.includes(":") ? "IP6" : "IP4";
  const payloads = codecs.map((codec) =>
    codec === "ulaw" ? PAYLOAD_PCMU : PAYLOAD_PCMA,
  );
  const lines = [
    "v=0",
    `o=checkstack ${sessionId} ${sessionVersion} IN ${ipVersion} ${address}`,
    "s=Checkstack",
    `c=IN ${ipVersion} ${address}`,
    "t=0 0",
    `m=audio ${rtpPort} RTP/AVP ${[...payloads, PAYLOAD_TELEPHONE_EVENT].join(" ")}`,
    ...codecs.map((codec) =>
      codec === "ulaw" ? "a=rtpmap:0 PCMU/8000" : "a=rtpmap:8 PCMA/8000",
    ),
    `a=rtpmap:${PAYLOAD_TELEPHONE_EVENT} telephone-event/8000`,
    `a=fmtp:${PAYLOAD_TELEPHONE_EVENT} 0-15`,
    "a=ptime:20",
    `a=${direction}`,
    "",
  ];
  return lines.join("\r\n");
}

export interface AudioAnswer {
  /** Remote RTP address; `undefined` when the stream is on hold (0.0.0.0). */
  address?: string;
  port: number;
  /** Chosen G.711 law and its payload type; `undefined` when nothing usable. */
  audio?: { law: G711Law; payloadType: number };
  /** Payload type of telephone-event/8000, if offered. */
  telephoneEventPayloadType?: number;
  direction: "sendrecv" | "recvonly" | "sendonly" | "inactive";
}

/** The port of an `m=` line (`49170`, or `49170/2` with a port count), 0 for none; undefined for anything else. */
function parseMediaPort({ text }: { text: string }): number | undefined {
  const match = /^(\d{1,5})(?:\/\d+)?$/.exec(text);
  const port = match ? Number(match[1]) : Number.NaN;
  return port <= 65_535 ? port : undefined;
}

/** Parse the first audio stream of an SDP body. Undefined when it has none, or none a packet could be sent to. */
export function parseAudioSdp({
  sdp,
}: {
  sdp: string;
}): AudioAnswer | undefined {
  const lines = sdp.split(/\r?\n/).map((line) => line.trim());
  let sessionAddress: string | undefined;
  let sessionDirection: AudioAnswer["direction"] | undefined;
  let inAudio = false;
  let audioSeen = false;
  let mediaAddress: string | undefined;
  let port = 0;
  let payloads: number[] = [];
  const rtpmap = new Map<number, string>();
  let direction: AudioAnswer["direction"] | undefined;

  for (const line of lines) {
    if (line.startsWith("m=")) {
      if (audioSeen) break;
      const [media, portText, , ...formats] = line.slice(2).split(/\s+/);
      inAudio = media === "audio";
      if (inAudio) {
        audioSeen = true;
        const parsedPort = parseMediaPort({ text: portText ?? "" });
        if (parsedPort === undefined) return undefined;
        port = parsedPort;
        payloads = formats
          .map((value) => Number.parseInt(value, 10))
          .filter((value) => Number.isFinite(value));
      }
      continue;
    }
    if (line.startsWith("c=")) {
      const match = /^c=IN\s+IP[46]\s+([^\s/]+)/.exec(line);
      if (match) {
        if (inAudio) mediaAddress = match[1];
        else if (!audioSeen) sessionAddress = match[1];
      }
      continue;
    }
    const attribute = /^a=(sendrecv|recvonly|sendonly|inactive)$/.exec(line);
    if (attribute) {
      const parsed = attribute[1] as AudioAnswer["direction"];
      if (inAudio) direction = parsed;
      else if (!audioSeen) sessionDirection = parsed;
      continue;
    }
    if (inAudio) {
      const map = /^a=rtpmap:(\d+)\s+([^/\s]+)\/(\d+)/.exec(line);
      if (map)
        rtpmap.set(
          Number.parseInt(map[1], 10),
          `${map[2].toUpperCase()}/${map[3]}`,
        );
    }
  }
  if (!audioSeen) return undefined;

  const address = mediaAddress ?? sessionAddress;
  const onHold = address === undefined || address === "0.0.0.0" || port === 0;

  let audio: AudioAnswer["audio"];
  for (const payloadType of payloads) {
    const name =
      payloadType === PAYLOAD_PCMU
        ? "PCMU/8000"
        : payloadType === PAYLOAD_PCMA
          ? "PCMA/8000"
          : rtpmap.get(payloadType);
    if (name === "PCMU/8000") {
      audio = { law: "ulaw", payloadType };
      break;
    }
    if (name === "PCMA/8000") {
      audio = { law: "alaw", payloadType };
      break;
    }
  }
  let telephoneEventPayloadType: number | undefined;
  for (const payloadType of payloads) {
    if (rtpmap.get(payloadType) === "TELEPHONE-EVENT/8000") {
      telephoneEventPayloadType = payloadType;
      break;
    }
  }

  return {
    address: onHold ? undefined : address,
    port,
    audio,
    telephoneEventPayloadType,
    direction: direction ?? sessionDirection ?? "sendrecv",
  };
}
