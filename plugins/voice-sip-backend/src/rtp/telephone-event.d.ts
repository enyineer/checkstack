/**
 * RFC 4733 telephone-event handling: payload parsing and a DTMF decoder that
 * turns the packet stream (start, continuation, triple-sent end packets) into
 * one digit per key press.
 */
import type { RtpPacket } from "./packet";
export interface TelephoneEvent {
    event: number;
    end: boolean;
    volume: number;
    /** Duration so far, in RTP timestamp units (8 kHz clock). */
    duration: number;
}
export declare function parseTelephoneEvent({ payload, }: {
    payload: Uint8Array;
}): TelephoneEvent | undefined;
/** Event number to DTMF character; `undefined` for non-DTMF events (flash, ...). */
export declare function eventToDigit({ event }: {
    event: number;
}): string | undefined;
/** Build a telephone-event payload (used by tests and by anything that sends DTMF). */
export declare function buildTelephoneEventPayload({ event, }: {
    event: TelephoneEvent;
}): Buffer;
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
export declare class DtmfDecoder {
    private readonly staleAfterMs;
    private readonly minDuration;
    private readonly pending;
    private readonly completed;
    constructor({ staleAfterMs, minDuration, }?: DtmfDecoderOptions);
    /** Returns the digits completed by this packet (usually zero or one). */
    push({ packet, nowMs }: {
        packet: RtpPacket;
        nowMs: number;
    }): string[];
    /**
     * Complete events whose end packets never arrived. Call on a timer or let
     * `push` do it opportunistically.
     */
    flush({ nowMs, except }: {
        nowMs: number;
        except?: number;
    }): string[];
    private markCompleted;
}
