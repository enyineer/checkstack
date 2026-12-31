import { describe, expect, it } from "bun:test";
import {
  bytesToPcm16,
  parseWavPcm16,
  pcm16ToBytes,
  resamplePcm16,
  createStreamingUpsampler,
} from "./audio";

function wav({
  samples,
  rate,
  dataSize,
}: {
  samples: number[];
  rate: number;
  dataSize?: number;
}) {
  const body = new Int16Array(samples);
  const out = new Uint8Array(44 + body.length * 2);
  const view = new DataView(out.buffer);
  const write = (offset: number, text: string) =>
    [...text].forEach((c, i) => (out[offset + i] = c.codePointAt(0)!));
  write(0, "RIFF");
  view.setUint32(4, 36 + body.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, dataSize ?? body.length * 2, true);
  out.set(pcm16ToBytes({ samples: body }), 44);
  return out;
}

describe("audio", () => {
  it("parses a mono 16-bit WAV", () => {
    const pcm = parseWavPcm16({
      wav: wav({ samples: [1, -2, 300], rate: 22_050 }),
    });
    expect(pcm.sampleRate).toBe(22_050);
    expect([...pcm.samples]).toEqual([1, -2, 300]);
  });

  it("takes the rest of a streamed WAV that declares no data size", () => {
    const pcm = parseWavPcm16({
      wav: wav({ samples: [5, 6, 7], rate: 8000, dataSize: 0 }),
    });
    expect([...pcm.samples]).toEqual([5, 6, 7]);
    const huge = parseWavPcm16({
      wav: wav({ samples: [5, 6], rate: 8000, dataSize: 0xff_ff_ff_ff }),
    });
    expect([...huge.samples]).toEqual([5, 6]);
  });

  it("rejects bytes that are not a WAV", () => {
    expect(() => parseWavPcm16({ wav: new Uint8Array(60) })).toThrow(
      "Not a WAV",
    );
  });

  it("resamples 22.05 kHz to 8 kHz, keeping a steady tone's level", () => {
    const rate = 22_050;
    const samples = Array.from({ length: rate }, () => 1000);
    const out = resamplePcm16({
      pcm: { samples: new Int16Array(samples), sampleRate: rate },
    });
    expect(out.sampleRate).toBe(8000);
    expect(out.samples.length).toBe(8000);
    expect(out.samples.every((s) => s === 1000)).toBe(true);
  });

  it("leaves 8 kHz audio alone and interpolates when upsampling", () => {
    const same = { samples: new Int16Array([1, 2]), sampleRate: 8000 };
    expect(resamplePcm16({ pcm: same })).toBe(same);
    const up = resamplePcm16({
      pcm: { samples: new Int16Array([0, 100, 200, 300]), sampleRate: 4000 },
    });
    expect(up.samples.length).toBe(8);
    expect(up.samples[1]).toBe(50);
  });

  it("round-trips little-endian bytes", () => {
    const samples = new Int16Array([0, 1, -1, 32_767, -32_768]);
    expect([...bytesToPcm16({ bytes: pcm16ToBytes({ samples }) })]).toEqual([
      ...samples,
    ]);
  });
});

describe("createStreamingUpsampler", () => {
  const samples = Int16Array.from({ length: 997 }, (_value, index) =>
    Math.round(Math.sin(index / 3) * 9000 + (index % 7) * 100),
  );

  for (const size of [1, 2, 160, 333, 997]) {
    it(`gives the same audio in pieces of ${size} as at once`, () => {
      const whole = resamplePcm16({
        pcm: { samples, sampleRate: 8000 },
        targetRate: 16_000,
      }).samples;
      const upsampler = createStreamingUpsampler({
        sourceRate: 8000,
        targetRate: 16_000,
      });
      const out: number[] = [];
      for (let at = 0; at < samples.length; at += size) {
        out.push(
          ...upsampler.push({ samples: samples.subarray(at, at + size) }),
        );
      }
      out.push(...upsampler.flush());
      expect(out).toEqual([...whole]);
    });
  }
});
