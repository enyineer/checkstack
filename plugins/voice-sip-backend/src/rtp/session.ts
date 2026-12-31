/**
 * One RTP media session: a UDP socket that sends a continuous, frame-paced
 * G.711 stream (prompt audio or comfort silence) and decodes RFC 4733 DTMF
 * from what it receives. In-band audio is counted but otherwise ignored.
 *
 * The socket and the send clock live on a thread of their own
 * (`pacer-worker.ts`), so the audio keeps its pace however busy the server is;
 * everything about what is received is decided here.
 *
 * Pod-local by nature: the socket and the thread belong to the call that
 * created them and die with it. Nothing here is a source of truth; the call
 * outcome is reported through CallEvents by the layer above.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { randomBytes } from "node:crypto";
import { decodeToLinear, encodePcm16, type G711Law } from "./g711";
import { parseRtpPacket } from "./packet";
import type { PlaybackResult } from "./pacer";
import {
  SENT_PACKETS,
  SENT_PROMPT_FRAMES,
  type FromPacer,
  type ToPacer,
} from "./pacer-protocol";
import { DtmfDecoder } from "./telephone-event";
import { PAYLOAD_TELEPHONE_EVENT } from "../sip/sdp";

export { FRAME_MS, SAMPLES_PER_FRAME, type PlaybackResult } from "./pacer";

/** How often a key press whose end got lost is looked for. */
const DTMF_FLUSH_MS = 40;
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
  id: number;
  resolve: (result: PlaybackResult) => void;
}

/** The thread of one session, and the answer to its `bind`. */
function startPacer({
  family,
  address,
  ports,
  counters,
}: {
  family: 4 | 6;
  address: string;
  ports: number[];
  counters: SharedArrayBuffer;
}): Promise<{ worker: Worker; port: number | undefined }> {
  const worker = new Worker(new URL("pacer-worker.ts", import.meta.url).href, {
    type: "module",
  });
  return new Promise((resolve, reject) => {
    const onError = (event: ErrorEvent) => {
      worker.terminate();
      reject(new Error(`The audio thread did not start: ${event.message}`));
    };
    worker.addEventListener("error", onError);
    worker.addEventListener(
      "message",
      (event: MessageEvent<FromPacer>) => {
        if (event.data.type !== "bound") return;
        worker.removeEventListener("error", onError);
        resolve({ worker, port: event.data.port });
      },
    );
    worker.postMessage({
      type: "bind",
      family,
      address,
      ports,
      counters,
    } satisfies ToPacer);
  });
}

/** One spelling per IPv6 address, so two of them compare. */
function canonicalAddress(address: string | undefined): string | undefined {
  if (address === undefined || isIP(address) !== 6) return address;
  return new URL(`http://[${address}]`).hostname.slice(1, -1);
}

export class RtpSession {
  private readonly worker: Worker;
  private readonly counters: Int32Array;
  private readonly family: 4 | 6;
  private readonly signalingAddress: string | undefined;
  /** The address the SDP named: `remote` may move to the trunk's (NAT). */
  private mediaAddress: string | undefined;
  private remote: RtpRemote | undefined;
  private latchedSsrc: number | undefined;
  private law: G711Law = "ulaw";
  private audioPayloadType = 0;
  private dtmfPayloadType: number | undefined;
  private flushTimer: ReturnType<typeof setInterval> | undefined;
  private playback: ActivePlayback | undefined;
  private playbacks = 0;
  private closed = false;
  private readonly decoder = new DtmfDecoder();
  private readonly digitListeners = new Set<
    (args: { digit: string }) => void
  >();
  private readonly audioListeners = new Set<
    (args: { samples: Int16Array }) => void
  >();
  private lastAudioSequence: number | undefined;
  private readonly received = {
    packetsReceived: 0,
    audioPacketsReceived: 0,
    dtmfPacketsReceived: 0,
  };

  private constructor({
    worker,
    counters,
    family,
    localPort,
    signalingAddress,
  }: {
    worker: Worker;
    counters: Int32Array;
    family: 4 | 6;
    localPort: number;
    signalingAddress: string | undefined;
  }) {
    this.worker = worker;
    this.counters = counters;
    this.family = family;
    this.signalingAddress = canonicalAddress(signalingAddress);
    this.localPort = localPort;
    worker.addEventListener("message", (event: MessageEvent<FromPacer>) => {
      const message = event.data;
      if (message.type === "closed") worker.terminate();
      else if (message.type === "datagram") this.handleDatagram(message);
      else if (message.type === "done" && message.id === this.playback?.id)
        this.settle({ result: "completed" });
    });
    // A thread that dies takes the audio with it; the call goes on to its end.
    worker.addEventListener("error", (event) => event.preventDefault());
    worker.addEventListener("close", () =>
      this.settle({ result: "interrupted" }),
    );
  }

  readonly localPort: number;

  get stats(): RtpSessionStats {
    return {
      ...this.received,
      packetsSent: Atomics.load(this.counters, SENT_PACKETS),
      promptFramesSent: Atomics.load(this.counters, SENT_PROMPT_FRAMES),
    };
  }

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
    const counters = new SharedArrayBuffer(8);
    const { worker, port } = await startPacer({
      family,
      address: bindAddress ?? (family === 6 ? "::" : "0.0.0.0"),
      ports: [...slots.slice(startIndex), ...slots.slice(0, startIndex)],
      counters,
    });
    if (port === undefined) {
      worker.terminate();
      throw new Error(
        `All RTP ports in ${portRange.min}-${portRange.max} are in use; widen rtpPortMin/rtpPortMax`,
      );
    }
    const session = new RtpSession({
      worker,
      counters: new Int32Array(counters),
      family,
      localPort: port,
      signalingAddress,
    });
    if (onDigit) session.digitListeners.add(onDigit);
    return session;
  }

  private post(message: ToPacer): void {
    this.worker.postMessage(message);
  }

  private sendMedia(): void {
    if (this.closed) return;
    this.post({
      type: "media",
      ...(this.remote === undefined ? {} : { remote: this.remote }),
      law: this.law,
      payloadType: this.audioPayloadType,
    });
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
    this.sendMedia();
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
      if (this.remote === remote) {
        this.remote = { address, port: remote.port };
        this.sendMedia();
      }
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
    if (this.flushTimer !== undefined || this.closed) return;
    this.post({ type: "start" });
    this.flushTimer = setInterval(() => {
      for (const digit of this.decoder.flush({ nowMs: performance.now() }))
        this.emitDigit({ digit });
    }, DTMF_FLUSH_MS);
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
    const id = ++this.playbacks;
    return new Promise<PlaybackResult>((resolve) => {
      this.playback = { id, resolve };
      this.post({ type: "play", id, data, loop });
    });
  }

  /** Cut the current prompt (barge-in). No-op when nothing is playing. */
  stopPlayback(): void {
    if (!this.playback) return;
    this.post({ type: "stop" });
    this.settle({ result: "interrupted" });
  }

  /**
   * End what is playing with a short fade instead of a cut: the next `ms` of it
   * ramp down to silence. Its `play` promise resolves "completed" after that.
   */
  fadeOut({ ms }: { ms: number }): void {
    if (this.playback) this.post({ type: "fade", ms });
  }

  get isPlaying(): boolean {
    return this.playback !== undefined;
  }

  close(): void {
    if (this.closed) return;
    this.stopPlayback();
    this.closed = true;
    if (this.flushTimer !== undefined) clearInterval(this.flushTimer);
    this.flushTimer = undefined;
    this.digitListeners.clear();
    this.audioListeners.clear();
    this.post({ type: "close" });
  }

  private settle({ result }: { result: PlaybackResult }): void {
    const active = this.playback;
    this.playback = undefined;
    active?.resolve(result);
  }

  private handleDatagram({
    data,
    address,
    port,
  }: {
    data: Uint8Array;
    address: string;
    port: number;
  }): void {
    if (this.closed) return;
    // The port is open to anybody who can reach this server, and a key press
    // acknowledges an alert: only the other side of this call is listened to.
    if (
      address !== this.mediaAddress &&
      address !== this.signalingAddress
    ) {
      return;
    }
    const packet = parseRtpPacket({ data });
    if (packet === undefined) return; // STUN, RTCP and noise are ignored
    const sourceChanged =
      this.remote === undefined ||
      this.remote.address !== address ||
      this.remote.port !== port;
    if (sourceChanged) {
      // Another stream of the same trunk (a call that had this port before).
      if (this.latchedSsrc !== undefined && this.latchedSsrc !== packet.ssrc)
        return;
      // Symmetric RTP: send back to wherever the media actually comes from. This
      // is what makes the stream work when the SDP carried a private address.
      this.remote = { address, port };
      this.sendMedia();
    }
    this.latchedSsrc = packet.ssrc;
    this.received.packetsReceived++;

    // Trunks send key presses with their own number or with the one offered.
    const isDtmf =
      packet.payloadType !== this.audioPayloadType &&
      (packet.payloadType === this.dtmfPayloadType ||
        packet.payloadType === PAYLOAD_TELEPHONE_EVENT);
    if (isDtmf) {
      this.received.dtmfPacketsReceived++;
      for (const digit of this.decoder.push({
        packet,
        nowMs: performance.now(),
      })) {
        this.emitDigit({ digit });
      }
    } else if (packet.payloadType === this.audioPayloadType) {
      this.received.audioPacketsReceived++;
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
