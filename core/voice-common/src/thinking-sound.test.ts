import { describe, expect, it } from "bun:test";
import {
  phoneWav,
  THINKING_CYCLE_MS,
  thinkingSoundPcm,
} from "./thinking-sound";

const pcm = thinkingSoundPcm();
const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);

describe("the thinking sound", () => {
  it("is one cycle of 8 kHz audio, quiet and mostly rest", () => {
    expect(samples.length).toBe((THINKING_CYCLE_MS * 8000) / 1000);
    expect(Math.max(...samples.map((value) => Math.abs(value)))).toBeLessThan(
      2500,
    );
    // The second half of the cycle is silent.
    expect(samples.slice(samples.length / 2).every((value) => value === 0)).toBe(
      true,
    );
  });

  it("has no clicks: it starts and ends at silence and never jumps", () => {
    expect(samples[0]).toBe(0);
    expect(samples.at(-1)).toBe(0);
    let step = 0;
    for (let index = 1; index < samples.length; index++)
      step = Math.max(step, Math.abs(samples[index]! - samples[index - 1]!));
    // No step larger than the steepest one of the higher note itself.
    expect(step).toBeLessThan(2200 * 2 * Math.sin((Math.PI * 523.25) / 8000) + 30);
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
