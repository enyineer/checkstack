import { describe, expect, it } from "bun:test";
import { pcm16ToBytes } from "@checkstack/voice-backend-api";
import { wavForWhisper } from "./wav";

describe("wavForWhisper", () => {
  it("makes a 16 kHz mono 16-bit WAV twice as long in samples as the 8 kHz input", () => {
    const wav = wavForWhisper({
      pcm8k: pcm16ToBytes({ samples: new Int16Array(8000).fill(1000) }),
    });
    const view = new DataView(wav.buffer);
    expect(String.fromCodePoint(...wav.subarray(0, 4))).toBe("RIFF");
    expect(String.fromCodePoint(...wav.subarray(8, 16))).toBe("WAVEfmt ");
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(28, true)).toBe(32_000);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(32_000);
    expect(view.getUint32(4, true)).toBe(wav.length - 8);
    expect(wav.length).toBe(44 + 32_000);
  });

  it("makes a valid empty WAV from no audio", () => {
    expect(wavForWhisper({ pcm8k: new Uint8Array(0) }).length).toBe(44);
  });
});
