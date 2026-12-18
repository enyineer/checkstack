import { describe, expect, it } from "bun:test";
import { buildRtpPacket, parseRtpPacket } from "./packet";
import {
  buildTelephoneEventPayload,
  DtmfDecoder,
  eventToDigit,
  parseTelephoneEvent,
} from "./telephone-event";

describe("RTP packet", () => {
  it("round-trips header fields and payload", () => {
    const built = buildRtpPacket({
      packet: {
        payloadType: 0,
        marker: true,
        sequenceNumber: 65_535,
        timestamp: 4_294_967_295,
        ssrc: 0xdead_beef,
        payload: new Uint8Array([1, 2, 3]),
      },
    });
    expect(built.length).toBe(15);
    expect(built[0]).toBe(0x80);
    expect(built[1]).toBe(0x80);
    const parsed = parseRtpPacket({ data: built });
    expect(parsed?.payloadType).toBe(0);
    expect(parsed?.marker).toBe(true);
    expect(parsed?.sequenceNumber).toBe(65_535);
    expect(parsed?.timestamp).toBe(4_294_967_295);
    expect(parsed?.ssrc).toBe(0xdead_beef);
    expect(Array.from(parsed?.payload ?? [])).toEqual([1, 2, 3]);
  });

  it("skips CSRCs, header extensions and padding", () => {
    const header = Buffer.from([
      0xb2, // V=2, P=1, X=1, CC=2
      0x65, // PT 101
      0,
      7,
      0,
      0,
      0,
      160,
      0,
      0,
      0,
      9,
    ]);
    const csrc = Buffer.alloc(8);
    const extension = Buffer.from([0xbe, 0xde, 0, 1, 1, 2, 3, 4]);
    const payload = Buffer.from([9, 8, 7]);
    const padding = Buffer.from([0, 0, 3]);
    const parsed = parseRtpPacket({
      data: Buffer.concat([header, csrc, extension, payload, padding]),
    });
    expect(parsed?.payloadType).toBe(101);
    expect(parsed?.sequenceNumber).toBe(7);
    expect(Array.from(parsed?.payload ?? [])).toEqual([9, 8, 7]);
  });

  it("rejects non-RTP datagrams", () => {
    expect(parseRtpPacket({ data: new Uint8Array(4) })).toBeUndefined();
    expect(
      parseRtpPacket({ data: Buffer.from("OPTIONS sip:x SIP/2.0\r\n\r\n") }),
    ).toBeUndefined();
    expect(
      parseRtpPacket({
        data: Buffer.from([0x90, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      }),
    ).toBeUndefined();
  });
});

function eventPacket({
  timestamp,
  event,
  end,
  duration,
  sequence,
}: {
  timestamp: number;
  event: number;
  end: boolean;
  duration: number;
  sequence: number;
}) {
  return {
    payloadType: 101,
    marker: false,
    sequenceNumber: sequence,
    timestamp,
    ssrc: 1,
    payload: buildTelephoneEventPayload({
      event: { event, end, volume: 10, duration },
    }),
  };
}

describe("telephone-event (RFC 4733)", () => {
  it("maps event numbers to DTMF characters", () => {
    expect(eventToDigit({ event: 0 })).toBe("0");
    expect(eventToDigit({ event: 9 })).toBe("9");
    expect(eventToDigit({ event: 10 })).toBe("*");
    expect(eventToDigit({ event: 11 })).toBe("#");
    expect(eventToDigit({ event: 12 })).toBe("A");
    expect(eventToDigit({ event: 15 })).toBe("D");
    expect(eventToDigit({ event: 16 })).toBeUndefined();
  });

  it("parses the payload bits", () => {
    const payload = Buffer.from([1, 0x8a, 0x03, 0x20]);
    expect(parseTelephoneEvent({ payload })).toEqual({
      event: 1,
      end: true,
      volume: 10,
      duration: 800,
    });
    expect(parseTelephoneEvent({ payload: new Uint8Array(3) })).toBeUndefined();
  });

  it("emits one digit per key press, with triple-sent end packets and repeated start packets", () => {
    const decoder = new DtmfDecoder();
    const digits: string[] = [];
    const push = (packet: ReturnType<typeof eventPacket>, nowMs: number) =>
      digits.push(...decoder.push({ packet, nowMs }));
    push(
      eventPacket({
        timestamp: 1000,
        event: 1,
        end: false,
        duration: 160,
        sequence: 1,
      }),
      0,
    );
    push(
      eventPacket({
        timestamp: 1000,
        event: 1,
        end: false,
        duration: 320,
        sequence: 2,
      }),
      20,
    );
    push(
      eventPacket({
        timestamp: 1000,
        event: 1,
        end: false,
        duration: 480,
        sequence: 3,
      }),
      40,
    );
    expect(digits).toEqual([]);
    push(
      eventPacket({
        timestamp: 1000,
        event: 1,
        end: true,
        duration: 640,
        sequence: 4,
      }),
      60,
    );
    push(
      eventPacket({
        timestamp: 1000,
        event: 1,
        end: true,
        duration: 640,
        sequence: 5,
      }),
      60,
    );
    push(
      eventPacket({
        timestamp: 1000,
        event: 1,
        end: true,
        duration: 640,
        sequence: 6,
      }),
      60,
    );
    expect(digits).toEqual(["1"]);
    push(
      eventPacket({
        timestamp: 9000,
        event: 10,
        end: true,
        duration: 400,
        sequence: 7,
      }),
      500,
    );
    expect(digits).toEqual(["1", "*"]);
  });

  it("handles an end packet that arrives without any start packet", () => {
    const decoder = new DtmfDecoder();
    expect(
      decoder.push({
        packet: eventPacket({
          timestamp: 5,
          event: 2,
          end: true,
          duration: 800,
          sequence: 1,
        }),
        nowMs: 0,
      }),
    ).toEqual(["2"]);
  });

  it("completes a press whose end packets were all lost, once a newer event starts or time passes", () => {
    const decoder = new DtmfDecoder({ staleAfterMs: 200 });
    decoder.push({
      packet: eventPacket({
        timestamp: 1,
        event: 7,
        end: false,
        duration: 160,
        sequence: 1,
      }),
      nowMs: 0,
    });
    expect(decoder.flush({ nowMs: 100 })).toEqual([]);
    expect(decoder.flush({ nowMs: 250 })).toEqual(["7"]);
    expect(decoder.flush({ nowMs: 500 })).toEqual([]);

    const second = new DtmfDecoder();
    second.push({
      packet: eventPacket({
        timestamp: 1,
        event: 3,
        end: false,
        duration: 160,
        sequence: 1,
      }),
      nowMs: 0,
    });
    expect(
      second.push({
        packet: eventPacket({
          timestamp: 2000,
          event: 4,
          end: true,
          duration: 320,
          sequence: 9,
        }),
        nowMs: 10,
      }),
    ).toEqual(["3", "4"]);
  });

  it("ignores non-DTMF events and honours the minimum duration", () => {
    const decoder = new DtmfDecoder({ minDuration: 400 });
    const push = (timestamp: number, event: number, duration: number) =>
      decoder.push({
        packet: eventPacket({
          timestamp,
          event,
          end: true,
          duration,
          sequence: timestamp,
        }),
        nowMs: 0,
      });
    expect(push(1, 66, 800)).toEqual([]);
    expect(push(2, 1, 80)).toEqual([]);
    expect(push(3, 1, 800)).toEqual(["1"]);
  });
});
