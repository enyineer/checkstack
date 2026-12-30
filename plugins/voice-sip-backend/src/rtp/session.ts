/**
 * One RTP media session: a UDP socket that sends a continuous, frame-paced
 * G.711 stream (prompt audio or comfort silence) and decodes RFC 4733 DTMF
 * from what it receives. In-band audio is counted but otherwise ignored.
 *
 * Pod-local by nature: the socket and the pacing timer belong to the call that
 * created them and die with it. Nothing here is a source of truth; the call
 * outcome is reported through CallEvents by the layer above.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createSocket, type RemoteInfo, type Socket } from "node:dgram";
import { randomBytes } from "node:crypto";
import { decodeToLinear, encodePcm16, silenceByte, type G711Law } from "./g711";
import { buildRtpPacket, parseRtpPacket } from "./packet";
import { DtmfDecoder } from "./telephone-event";
import { PAYLOAD_TELEPHONE_EVENT } from "../sip/sdp";

export const FRAME_MS = 20;
export const SAMPLES_PER_FRAME = 160;
/** Lost packets bridged with silence in the received audio. */
const MAX_GAP_PACKETS = 10;

export interface PortRange {
  min: number;
  max: number;
}

export interface RtpRemote {
  address: string;
  port: number;
}

export interface RtpSessionStats {
  packetsSent: number;
  packetsReceived: number;
  /** Received packets carrying the negotiated audio payload type. */
  audioPacketsReceived: number;
  dtmfPacketsReceived: number;
  /** Frames sent that carried prompt audio (not comfort silence). */
  promptFramesSent: number;
}

export type PlaybackResult = "completed" | "interrupted";

export interface OpenRtpSessionArgs {
  portRange: PortRange;
  bindAddress?: string;
  /**
   * The address the offer advertises for media. An IPv6 address opens an IPv6
   * socket; without one the signalling address decides.
   */
  mediaLocalAddress?: string;
  /**
   * The address of the trunk. Media is taken from there and from the address the
   * SDP names, from nowhere else.
   */
  signalingAddress?: string;
  /** Invoked for every decoded DTMF digit. */
  onDigit?: (args: { digit: string }) => void;
}

interface ActivePlayback {
  /** G.711 bytes still to send. */
  data: Uint8Array;
  offset: number;
  /** Start over at the end, until faded out or stopped. */
  loop: boolean;
  resolve: (result: PlaybackResult) => void;
}

/** One spelling per IPv6 address, so two of them compare. */
function canonicalAddress(address: string | undefined): string | undefined {
  if (address === undefined || isIP(address) !== 6) return address;
  return new URL(`http://[${address}]`).hostname.slice(1, -1);
}

export class RtpSession {
  private readonly socket: Socket;
  private readonly family: 4 | 6;
  private readonly signalingAddress: string | undefined;
  /** The address the SDP named: `remote` may move to the trunk's (NAT). */
  private mediaAddress: string | undefined;
  private remote: RtpRemote | undefined;
  private latchedSsrc: number | undefined;
  private law: G711Law = "ulaw";
  private audioPayloadType = 0;
  private dtmfPayloadType: number | undefined;
  private readonly ssrc = randomBytes(4).readUInt32BE(0);
  private sequenceNumber = randomBytes(2).readUInt16BE(0);
  private timestamp = randomBytes(4).readUInt32BE(0);
  private firstPacket = true;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private nextTickAt = 0;
  private playback: ActivePlayback | undefined;
  private closed = false;
  private readonly decoder = new DtmfDecoder();
  private readonly digitListeners = new Set<
    (args: { digit: string }) => void
  >();
  private readonly audioListeners = new Set<
    (args: { samples: Int16Array }) => void
  >();
  private lastAudioSequence: number | undefined;
  readonly stats: RtpSessionStats = {
    packetsSent: 0,
    packetsReceived: 0,
    audioPacketsReceived: 0,
    dtmfPacketsReceived: 0,
    promptFramesSent: 0,
  };

  private constructor({
    socket,
    family,
    localPort,
    signalingAddress,
  }: {
    family: 4 | 6;
    socket: Socket;
    localPort: number;
    signalingAddress: string | undefined;
  }) {
    this.socket = socket;
    this.family = family;
    this.signalingAddress = canonicalAddress(signalingAddress);
    this.localPort = localPort;
    socket.on("message", (data, info) => this.handleDatagram({ data, info }));
    // A late ICMP unreachable must not crash the process.
    socket.on("error", () => {});
  }

  readonly localPort: number;

  /** Bind a socket on the first free even port in the range. */
  static async open({
    portRange,
    bindAddress,
    mediaLocalAddress,
    signalingAddress,
    onDigit,
  }: OpenRtpSessionArgs): Promise<RtpSession> {
    const family =
      [mediaLocalAddress, signalingAddress]
        .map((address) => isIP(address ?? ""))
        .find((version) => version !== 0) === 6
        ? 6
        : 4;
    const slots: number[] = [];
    const first = portRange.min % 2 === 0 ? portRange.min : portRange.min + 1;
    for (let port = first; port <= portRange.max; port += 2) slots.push(port);
    if (slots.length === 0) {
      throw new Error(
        `No usable even RTP port in range ${portRange.min}-${portRange.max}`,
      );
    }
    const startIndex = randomBytes(2).readUInt16BE(0) % slots.length;
    for (let attempt = 0; attempt < slots.length; attempt++) {
      const port = slots[(startIndex + attempt) % slots.length];
      const socket = createSocket(family === 6 ? "udp6" : "udp4");
      try {
        await new Promise<void>((resolve, reject) => {
          const onError = (error: Error) => reject(error);
          socket.once("error", onError);
          socket.bind(port, bindAddress ?? (family === 6 ? "::" : "0.0.0.0"), () => {
            socket.off("error", onError);
            resolve();
          });
        });
      } catch {
        socket.close();
        continue;
      }
      const session = new RtpSession({
        socket,
        family,
        localPort: port,
        signalingAddress,
      });
      if (onDigit) session.digitListeners.add(onDigit);
      return session;
    }
    throw new Error(
      `All RTP ports in ${portRange.min}-${portRange.max} are in use; widen rtpPortMin/rtpPortMax`,
    );
  }

  /** Apply the negotiated media parameters. May be called again after a re-INVITE. */
  configure({
    remote,
    law,
    audioPayloadType,
    dtmfPayloadType,
  }: {
    remote?: RtpRemote;
    law: G711Law;
    audioPayloadType: number;
    dtmfPayloadType?: number;
  }): void {
    if (remote !== undefined) {
      this.remote = remote;
      this.mediaAddress = canonicalAddress(remote.address);
      // A new address starts a new stream (the callee after an announcement).
      this.latchedSsrc = undefined;
      if (isIP(remote.address) === 0) void this.resolveMediaHost({ remote });
    }
    this.law = law;
    this.audioPayloadType = audioPayloadType;
    this.dtmfPayloadType = dtmfPayloadType;
  }

  /**
   * An SDP may name a host. Packets arrive from its address, so that is what
   * they are compared with. Until it is known, or when it cannot be resolved,
   * only media from the trunk itself is taken.
   */
  private async resolveMediaHost({
    remote,
  }: {
    remote: RtpRemote;
  }): Promise<void> {
    try {
      const { address } = await lookup(remote.address, {
        family: this.family,
      });
      // The other side may have named another address in the meantime.
      if (this.mediaAddress !== remote.address) return;
      this.mediaAddress = address;
      if (this.remote === remote) this.remote = { address, port: remote.port };
    } catch {
      // Nothing can be sent to this host either.
    }
  }

  get remoteEndpoint(): RtpRemote | undefined {
    return this.remote;
  }

  get dtmfNegotiated(): boolean {
    return this.dtmfPayloadType !== undefined;
  }

  onDigit({
    listener,
  }: {
    listener: (args: { digit: string }) => void;
  }): () => void {
    this.digitListeners.add(listener);
    return () => this.digitListeners.delete(listener);
  }

  /**
   * Receive what the far end says: every audio packet decoded to 16-bit linear
   * samples at 8 kHz, in arrival order. A short run of lost packets is filled
   * with silence so the audio keeps its timing. Returns an unsubscribe.
   */
  onAudio({
    listener,
  }: {
    listener: (args: { samples: Int16Array }) => void;
  }): () => void {
    this.audioListeners.add(listener);
    return () => this.audioListeners.delete(listener);
  }

  /** Start the paced send loop (silence until something is played). */
  start(): void {
    if (this.timer !== undefined || this.closed) return;
    this.nextTickAt = performance.now();
    this.scheduleTick();
  }

  /**
   * Play 8 kHz 16-bit little-endian mono PCM. Resolves when the last frame is
   * out ("completed") or when `stopPlayback` / a newer `play` cut it short.
   */
  play({
    pcm,
    loop = false,
  }: {
    pcm: Uint8Array;
    loop?: boolean;
  }): Promise<PlaybackResult> {
    this.stopPlayback();
    if (this.closed) return Promise.resolve("interrupted");
    const data = encodePcm16({ pcm, law: this.law });
    if (data.length === 0) return Promise.resolve("completed");
    return new Promise<PlaybackResult>((resolve) => {
      this.playback = { data, offset: 0, loop, resolve };
    });
  }

  /** Cut the current prompt (barge-in). No-op when nothing is playing. */
  stopPlayback(): void {
    const active = this.playback;
    this.playback = undefined;
    active?.resolve("interrupted");
  }

  /**
   * End what is playing with a short fade instead of a cut: the next `ms` of it
   * ramp down to silence. Its `play` promise resolves "completed" after that.
   */
  fadeOut({ ms }: { ms: number }): void {
    const active = this.playback;
    if (!active) return;
    const length = (ms / FRAME_MS) * SAMPLES_PER_FRAME;
    const next = new Uint8Array(
      active.loop
        ? length
        : Math.min(length, active.data.length - active.offset),
    );
    for (let index = 0; index < next.length; index++) {
      next[index] = active.data[(active.offset + index) % active.data.length]!;
    }
    const samples = decodeToLinear({ data: next, law: this.law });
    for (let index = 0; index < samples.length; index++) {
      samples[index] = Math.round(
        samples[index]! * (1 - (index + 1) / samples.length),
      );
    }
    active.data = encodePcm16({
      pcm: new Uint8Array(samples.buffer),
      law: this.law,
    });
    active.offset = 0;
    active.loop = false;
  }

  get isPlaying(): boolean {
    return this.playback !== undefined;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopPlayback();
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.digitListeners.clear();
    this.audioListeners.clear();
    try {
      this.socket.close();
    } catch {
      // already closed
    }
  }

  private scheduleTick(): void {
    if (this.closed) return;
    const delay = Math.max(0, this.nextTickAt - performance.now());
    this.timer = setTimeout(() => this.tick(), delay);
  }

  private tick(): void {
    if (this.closed) return;
    // Catch up if the event loop stalled, but never burst more than a few frames.
    let sent = 0;
    while (performance.now() >= this.nextTickAt && sent < 5) {
      this.sendFrame();
      this.nextTickAt += FRAME_MS;
      sent++;
    }
    if (performance.now() - this.nextTickAt > 200)
      this.nextTickAt = performance.now();
    for (const digit of this.decoder.flush({ nowMs: performance.now() }))
      this.emitDigit({ digit });
    this.scheduleTick();
  }

  private sendFrame(): void {
    const frame = new Uint8Array(SAMPLES_PER_FRAME).fill(
      silenceByte({ law: this.law }),
    );
    const active = this.playback;
    let finished: ActivePlayback | undefined;
    if (active !== undefined) {
      const chunk = active.data.subarray(
        active.offset,
        active.offset + SAMPLES_PER_FRAME,
      );
      frame.set(chunk);
      active.offset += SAMPLES_PER_FRAME;
      this.stats.promptFramesSent++;
      // A looping sound is filled up from its start, without a gap.
      if (active.loop && active.offset >= active.data.length) {
        const rest = SAMPLES_PER_FRAME - chunk.length;
        frame.set(active.data.subarray(0, rest), chunk.length);
        active.offset = rest;
      }
      if (!active.loop && active.offset >= active.data.length) {
        finished = active;
        this.playback = undefined;
      }
    }
    if (this.remote !== undefined) {
      const packet = buildRtpPacket({
        packet: {
          payloadType: this.audioPayloadType,
          marker: this.firstPacket,
          sequenceNumber: this.sequenceNumber,
          timestamp: this.timestamp,
          ssrc: this.ssrc,
          payload: frame,
        },
      });
      this.firstPacket = false;
      try {
        this.socket.send(packet, this.remote.port, this.remote.address, () => {});
      } catch {
        // A packet that cannot be sent is a lost packet, never the end of the process.
      }
      this.stats.packetsSent++;
    }
    this.sequenceNumber = (this.sequenceNumber + 1) & 0xFF_FF;
    this.timestamp = (this.timestamp + SAMPLES_PER_FRAME) >>> 0;
    finished?.resolve("completed");
  }

  private handleDatagram({
    data,
    info,
  }: {
    data: Buffer;
    info: RemoteInfo;
  }): void {
    if (this.closed) return;
    // The port is open to anybody who can reach this server, and a key press
    // acknowledges an alert: only the other side of this call is listened to.
    if (
      info.address !== this.mediaAddress &&
      info.address !== this.signalingAddress
    ) {
      return;
    }
    const packet = parseRtpPacket({ data });
    if (packet === undefined) return; // STUN, RTCP and noise are ignored
    const sourceChanged =
      this.remote === undefined ||
      this.remote.address !== info.address ||
      this.remote.port !== info.port;
    if (sourceChanged) {
      // Another stream of the same trunk (a call that had this port before).
      if (this.latchedSsrc !== undefined && this.latchedSsrc !== packet.ssrc)
        return;
      // Symmetric RTP: send back to wherever the media actually comes from. This
      // is what makes the stream work when the SDP carried a private address.
      this.remote = { address: info.address, port: info.port };
    }
    this.latchedSsrc = packet.ssrc;
    this.stats.packetsReceived++;

    // Trunks send key presses with their own number or with the one offered.
    const isDtmf =
      packet.payloadType !== this.audioPayloadType &&
      (packet.payloadType === this.dtmfPayloadType ||
        packet.payloadType === PAYLOAD_TELEPHONE_EVENT);
    if (isDtmf) {
      this.stats.dtmfPacketsReceived++;
      for (const digit of this.decoder.push({
        packet,
        nowMs: performance.now(),
      })) {
        this.emitDigit({ digit });
      }
    } else if (packet.payloadType === this.audioPayloadType) {
      this.stats.audioPacketsReceived++;
      if (this.audioListeners.size > 0) this.emitAudio({ packet });
    }
  }

  private emitAudio({
    packet,
  }: {
    packet: { sequenceNumber: number; payload: Uint8Array };
  }): void {
    const samples = decodeToLinear({ data: packet.payload, law: this.law });
    const previous = this.lastAudioSequence;
    this.lastAudioSequence = packet.sequenceNumber;
    if (previous !== undefined) {
      const missing =
        ((packet.sequenceNumber - previous - 1) & 0xFF_FF) % 0x80_00;
      // A few lost packets are bridged with silence; a long gap is not invented.
      for (let index = 0; index < Math.min(missing, MAX_GAP_PACKETS); index++) {
        this.notifyAudio({ samples: new Int16Array(samples.length) });
      }
    }
    this.notifyAudio({ samples });
  }

  private notifyAudio({ samples }: { samples: Int16Array }): void {
    for (const listener of this.audioListeners) listener({ samples });
  }

  private emitDigit({ digit }: { digit: string }): void {
    for (const listener of this.digitListeners) listener({ digit });
  }
}
