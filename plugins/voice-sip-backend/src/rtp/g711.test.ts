import { describe, expect, it } from "bun:test";
import {
  alawToLinear,
  decodeToLinear,
  encodePcm16,
  linearToAlaw,
  linearToUlaw,
  silenceByte,
  ulawToLinear,
} from "./g711";

describe("G.711 u-law", () => {
  it("maps the reference points", () => {
    expect(linearToUlaw({ sample: 0 })).toBe(0xff);
    expect(ulawToLinear({ byte: 0xff })).toBe(0);
    expect(ulawToLinear({ byte: 0x00 })).toBe(-32_124);
    expect(ulawToLinear({ byte: 0x80 })).toBe(32_124);
    expect(linearToUlaw({ sample: 32_767 })).toBe(0x80);
    expect(linearToUlaw({ sample: -32_768 })).toBe(0x00);
  });

  it("round-trips every code to a fixed point (decode(encode(decode(x))) === decode(x))", () => {
    for (let byte = 0; byte < 256; byte++) {
      const linear = ulawToLinear({ byte });
      const again = ulawToLinear({ byte: linearToUlaw({ sample: linear }) });
      expect(again).toBe(linear);
    }
  });

  it("keeps quantisation error within 4 percent plus the bias for speech levels", () => {
    for (let sample = -30_000; sample <= 30_000; sample += 137) {
      const decoded = ulawToLinear({ byte: linearToUlaw({ sample }) });
      expect(Math.abs(decoded - sample)).toBeLessThanOrEqual(
        Math.abs(sample) * 0.04 + 40,
      );
    }
  });
});

describe("G.711 A-law", () => {
  it("maps the reference points", () => {
    expect(alawToLinear({ byte: 0xd5 })).toBe(8);
    expect(alawToLinear({ byte: 0x55 })).toBe(-8);
    expect(alawToLinear({ byte: 0xaa })).toBe(32_256);
    expect(linearToAlaw({ sample: 32_767 })).toBe(0xaa);
    expect(linearToAlaw({ sample: -32_768 })).toBe(0x2a);
    expect(linearToAlaw({ sample: 0 })).toBe(0xd5);
  });

  it("round-trips every code to a fixed point", () => {
    for (let byte = 0; byte < 256; byte++) {
      const linear = alawToLinear({ byte });
      const again = alawToLinear({ byte: linearToAlaw({ sample: linear }) });
      expect(again).toBe(linear);
    }
  });

  it("keeps quantisation error within 4 percent plus the step for speech levels", () => {
    for (let sample = -30_000; sample <= 30_000; sample += 137) {
      const decoded = alawToLinear({ byte: linearToAlaw({ sample }) });
      expect(Math.abs(decoded - sample)).toBeLessThanOrEqual(
        Math.abs(sample) * 0.04 + 40,
      );
    }
  });
});

describe("PCM helpers", () => {
  it("encodes little-endian 16-bit PCM and decodes it back", () => {
    const samples = new Int16Array([0, 1000, -1000, 20_000, -20_000]);
    const pcm = new Uint8Array(samples.buffer);
    for (const law of ["ulaw", "alaw"] as const) {
      const encoded = encodePcm16({ pcm, law });
      expect(encoded.length).toBe(5);
      const decoded = decodeToLinear({ data: encoded, law });
      for (const [index, sample] of samples.entries()) {
        expect(Math.abs(decoded[index] - sample)).toBeLessThanOrEqual(
          Math.abs(sample) * 0.04 + 40,
        );
      }
    }
  });

  it("ignores a trailing odd byte and reports silence bytes", () => {
    expect(
      encodePcm16({ pcm: new Uint8Array([1, 0, 9]), law: "ulaw" }).length,
    ).toBe(1);
    expect(ulawToLinear({ byte: silenceByte({ law: "ulaw" }) })).toBe(0);
    expect(
      Math.abs(alawToLinear({ byte: silenceByte({ law: "alaw" }) })),
    ).toBeLessThanOrEqual(8);
  });
});
