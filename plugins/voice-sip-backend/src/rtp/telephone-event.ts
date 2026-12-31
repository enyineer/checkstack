/**
 * RFC 4733 telephone-event handling: payload parsing and a DTMF decoder that
 * turns the packet stream (start, continuation, triple-sent end packets) into
 * one digit per key press.
 */
import type { RtpPacket } from "./packet";

const EVENT_CHARACTERS = "0123456789*#ABCD";

export interface TelephoneEvent {
  event: number;
  end: boolean;
  volume: number;
  /** Duration so far, in RTP timestamp units (8 kHz clock). */
  duration: number;
}

export function parseTelephoneEvent({
  payload,
}: {
  payload: Uint8Array;
}): TelephoneEvent | undefined {
  if (payload.length < 4) return undefined;
  return {
    event: payload[0],
    end: (payload[1] & 0x80) !== 0,
    volume: payload[1] & 0x3F,
    duration: (payload[2] << 8) | payload[3],
  };
}

/** Event number to DTMF character; `undefined` for non-DTMF events (flash, ...). */
export function eventToDigit({ event }: { event: number }): string | undefined {
  return event >= 0 && event < EVENT_CHARACTERS.length
    ? EVENT_CHARACTERS[event]
    : undefined;
}

/** Build a telephone-event payload (used by tests and by anything that sends DTMF). */
export function buildTelephoneEventPayload({
  event,
}: {
  event: TelephoneEvent;
}): Buffer {
  const buffer = Buffer.alloc(4);
  buffer[0] = event.event;
  buffer[1] = (event.end ? 0x80 : 0) | (event.volume & 0x3F);
  buffer.writeUInt16BE(event.duration & 0xFF_FF, 2);
  return buffer;
}

interface PendingEvent {
  event: number;
  lastSeenMs: number;
  duration: number;
}

export interface DtmfDecoderOptions {
  /**
   * Emit a digit whose end packets were all lost after this many ms of
   * silence on the event. Defaults to 200 ms (> two packet intervals).
   */
  staleAfterMs?: number;
  /** Ignore key presses shorter than this many timestamp units. Default 0. */
  minDuration?: number;
}

/**
 * Stateful decoder. Feed it every packet of the telephone-event payload type
 * via `push`. RFC 4733 events are identified by their RTP timestamp, which is
 * constant for the whole key press; end packets are sent three times, so each
 * timestamp is reported once.
 */
export class DtmfDecoder {
  private readonly staleAfterMs: number;
  private readonly minDuration: number;
  private readonly pending = new Map<number, PendingEvent>();
  private readonly completed: number[] = [];

  constructor({
    staleAfterMs = 200,
    minDuration = 0,
  }: DtmfDecoderOptions = {}) {
    this.staleAfterMs = staleAfterMs;
    this.minDuration = minDuration;
  }

  /** Returns the digits completed by this packet (usually zero or one). */
  push({ packet, nowMs }: { packet: RtpPacket; nowMs: number }): string[] {
    const parsed = parseTelephoneEvent({ payload: packet.payload });
    if (parsed === undefined) return [];
    const digits = this.flush({ nowMs, except: packet.timestamp });
    const key = packet.timestamp;
    if (this.completed.includes(key)) return digits;

    const existing = this.pending.get(key);
    if (!parsed.end) {
      this.pending.set(key, {
        event: parsed.event,
        lastSeenMs: nowMs,
        duration: Math.max(parsed.duration, existing?.duration ?? 0),
      });
      return digits;
    }
    this.pending.delete(key);
    this.markCompleted({ key });
    const digit = eventToDigit({ event: parsed.event });
    if (
      digit !== undefined &&
      Math.max(parsed.duration, existing?.duration ?? 0) >= this.minDuration
    ) {
      digits.push(digit);
    }
    return digits;
  }

  /**
   * Complete events whose end packets never arrived. Call on a timer or let
   * `push` do it opportunistically.
   */
  flush({ nowMs, except }: { nowMs: number; except?: number }): string[] {
    const digits: string[] = [];
    for (const [key, pending] of this.pending) {
      if (key === except) continue;
      // A newer timestamp means the previous key press is over; otherwise
      // wait for the stale window.
      const superseded = except !== undefined && key !== except;
      if (superseded || nowMs - pending.lastSeenMs >= this.staleAfterMs) {
        this.pending.delete(key);
        this.markCompleted({ key });
        const digit = eventToDigit({ event: pending.event });
        if (digit !== undefined && pending.duration >= this.minDuration)
          digits.push(digit);
      }
    }
    return digits;
  }

  private markCompleted({ key }: { key: number }): void {
    this.completed.push(key);
    if (this.completed.length > 32) this.completed.shift();
  }
}
