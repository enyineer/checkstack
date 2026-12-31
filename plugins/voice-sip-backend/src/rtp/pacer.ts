/**
 * The send side of one RTP stream: which G.711 frame goes out when, with which
 * sequence number and timestamp. Clock-free (every method takes the time), so
 * tests drive it directly; `pacer-worker.ts` runs it on its own thread.
 *
 * The stream is continuous: comfort silence unless something is played. The
 * timestamp follows real time. A short stall is caught up with a few frames at
 * once; after a long one the missed frames are skipped (the timestamp jumps
 * over them and the next packet carries the marker bit), while what is being
 * played continues where it was, so no words are lost.
 */
import { decodeToLinear, encodePcm16, silenceByte, type G711Law } from "./g711";

export const FRAME_MS = 20;
export const SAMPLES_PER_FRAME = 160;
/** A stall up to this long is sent as a burst the far end's jitter buffer takes. */
export const MAX_CATCH_UP_MS = 100;

export type PlaybackResult = "completed" | "interrupted";

export interface OutgoingFrame {
  payload: Uint8Array;
  sequenceNumber: number;
  timestamp: number;
  marker: boolean;
  /** Whether it carries played audio (not comfort silence). */
  prompt: boolean;
}

interface ActivePlayback {
  id: number;
  data: Uint8Array;
  offset: number;
  loop: boolean;
}

export class PacedStream {
  private law: G711Law = "ulaw";
  private sequenceNumber: number;
  private timestamp: number;
  private marker = true;
  private nextAt: number | undefined;
  private playback: ActivePlayback | undefined;

  constructor({
    sequenceNumber,
    timestamp,
    onDone,
  }: {
    sequenceNumber: number;
    timestamp: number;
    /** The last frame of playback `id` was handed out. */
    onDone: (args: { id: number }) => void;
  }) {
    this.sequenceNumber = sequenceNumber;
    this.timestamp = timestamp;
    this.onDone = onDone;
  }

  private readonly onDone: (args: { id: number }) => void;

  setLaw({ law }: { law: G711Law }): void {
    this.law = law;
  }

  /** Play G.711 data; it replaces what is playing. */
  play({ id, data, loop }: { id: number; data: Uint8Array; loop: boolean }) {
    this.playback = { id, data, offset: 0, loop };
  }

  stop(): void {
    this.playback = undefined;
  }

  /**
   * End what is playing with a fade: the next `ms` of it follow a raised cosine
   * down to silence, so neither end of the fade has an audible edge.
   */
  fadeOut({ ms }: { ms: number }): void {
    const active = this.playback;
    if (!active) return;
    const length = Math.round(ms / FRAME_MS) * SAMPLES_PER_FRAME;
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
      const gain = 0.5 + 0.5 * Math.cos((Math.PI * (index + 1)) / samples.length);
      samples[index] = Math.round(samples[index]! * gain);
    }
    active.data = encodePcm16({
      pcm: new Uint8Array(samples.buffer),
      law: this.law,
    });
    active.offset = 0;
    active.loop = false;
  }

  /** When the next frame is due. */
  dueAt({ nowMs }: { nowMs: number }): number {
    return (this.nextAt ??= nowMs);
  }

  /** The frames that are due at `nowMs`, in order. */
  due({ nowMs }: { nowMs: number }): OutgoingFrame[] {
    let next = this.dueAt({ nowMs });
    const behind = nowMs - next;
    if (behind > MAX_CATCH_UP_MS) {
      const skipped = Math.floor(behind / FRAME_MS);
      next += skipped * FRAME_MS;
      this.timestamp = (this.timestamp + skipped * SAMPLES_PER_FRAME) >>> 0;
      this.marker = true;
    }
    const frames: OutgoingFrame[] = [];
    while (nowMs >= next) {
      frames.push(this.frame());
      next += FRAME_MS;
    }
    this.nextAt = next;
    return frames;
  }

  private frame(): OutgoingFrame {
    const payload = new Uint8Array(SAMPLES_PER_FRAME).fill(
      silenceByte({ law: this.law }),
    );
    const active = this.playback;
    let finished: number | undefined;
    if (active) {
      const chunk = active.data.subarray(
        active.offset,
        active.offset + SAMPLES_PER_FRAME,
      );
      payload.set(chunk);
      active.offset += SAMPLES_PER_FRAME;
      if (active.offset >= active.data.length) {
        if (active.loop) {
          // Filled up from its start, so it repeats without a gap.
          const rest = SAMPLES_PER_FRAME - chunk.length;
          payload.set(active.data.subarray(0, rest), chunk.length);
          active.offset = rest;
        } else {
          finished = active.id;
          this.playback = undefined;
        }
      }
    }
    const frame: OutgoingFrame = {
      payload,
      sequenceNumber: this.sequenceNumber,
      timestamp: this.timestamp,
      marker: this.marker,
      prompt: active !== undefined,
    };
    this.marker = false;
    this.sequenceNumber = (this.sequenceNumber + 1) & 0xFF_FF;
    this.timestamp = (this.timestamp + SAMPLES_PER_FRAME) >>> 0;
    if (finished !== undefined) this.onDone({ id: finished });
    return frame;
  }
}
