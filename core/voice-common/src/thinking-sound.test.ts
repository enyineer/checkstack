import { describe, expect, it } from "bun:test";
import {
  phoneWav,
  shortenedPcm,
  THINKING_CYCLE_MS,
  thinkingSoundPcm,
} from "./thinking-sound";

const pcm = await thinkingSoundPcm();
const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);

describe("the thinking sound", () => {
  it("is one cycle of 8 kHz audio", () => {
    expect(samples.length).toBe((THINKING_CYCLE_MS * 8000) / 1000);
  });

  it("is as loud as a voice on the line, without long gaps a phone would treat as silence", () => {
    const levels: number[] = [];
    for (let at = 0; at + 800 <= samples.length; at += 800) {
      const power =
        samples.slice(at, at + 800).reduce((sum, v) => sum + v * v, 0) / 800;
      levels.push(10 * Math.log10(Math.max(power, 1) / 32_768 ** 2));
    }
    const audible = levels.filter((level) => level > -40);
    expect(audible.length / levels.length).toBeGreaterThan(0.85);
    const mean =
      10 *
      Math.log10(
        audible.reduce((sum, level) => sum + 10 ** (level / 10), 0) /
          audible.length,
      );
    // -5 to -15 dBm0 (ITU-T E.180) is about -11 to -21 dB below digital full scale.
    expect(mean).toBeGreaterThan(-21);
    expect(mean).toBeLessThan(-11);
  });

  it("sits in the middle of the phone band, not at its low edge", () => {
    const powerAt = (hz: number) => {
      const factor = 2 * Math.cos((2 * Math.PI * hz) / 8000);
      let previous = 0;
      let before = 0;
      for (const value of samples) {
        const next = value + factor * previous - before;
        before = previous;
        previous = next;
      }
      return previous ** 2 + before ** 2 - factor * previous * before;
    };
    let all = 0;
    let middle = 0;
    for (let hz = 100; hz < 3900; hz += 5) {
      const power = powerAt(hz);
      all += power;
      if (hz >= 500 && hz <= 3000) middle += power;
    }
    expect(middle / all).toBeGreaterThan(0.9);
  });

  it("has no clicks: it repeats without a jump and each note swells softly", () => {
    expect(Math.abs(samples[0]! - samples.at(-1)!)).toBeLessThan(60);
    // A hammer knock would be loud at once: the first 2 ms are next to silent.
    const start = Math.max(
      ...Array.from(samples.slice(0, 16), (value) => Math.abs(value)),
    );
    expect(start).toBeLessThan(200);
  });

  it("can be shortened to a clip that ends in silence", () => {
    const short = shortenedPcm({ pcm, ms: 2000, fadeMs: 700 });
    const heard = new Int16Array(short.buffer);
    expect(heard.length).toBe(16_000);
    expect(heard.at(-1)).toBe(0);
    expect(heard[9000]).toBe(samples[9000]!);
    expect(samples).not.toEqual(heard);
  });

  it("is wrapped as a mono 8 kHz WAV", () => {
    const wav = phoneWav({ pcm });
    const view = new DataView(wav.buffer);
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe("RIFF");
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(8000);
    expect(wav.length).toBe(44 + pcm.length);
  });
});
