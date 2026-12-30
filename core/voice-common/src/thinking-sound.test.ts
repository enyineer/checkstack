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
  it("is one cycle of 8 kHz audio, well below the level of speech", () => {
    expect(samples.length).toBe((THINKING_CYCLE_MS * 8000) / 1000);
    const peak = Math.max(...Array.from(samples, (value) => Math.abs(value)));
    expect(peak).toBeGreaterThan(2000);
    expect(peak).toBeLessThan(6000);
  });

  it("has no clicks: it repeats without a jump and each note swells softly", () => {
    expect(Math.abs(samples[0]! - samples.at(-1)!)).toBeLessThan(60);
    // The loudest 2 ms of the first 20 ms: a hammer knock would be loud at once.
    const start = Math.max(
      ...Array.from(samples.slice(0, 160), (value) => Math.abs(value)),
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
