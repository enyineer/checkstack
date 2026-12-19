import { describe, expect, it } from "bun:test";
import { parseWavPcm16 } from "@checkstack/voice-backend-api";
import { wavFromPcm16 } from "./wav";

describe("wavFromPcm16", () => {
  it("writes a WAV that parses back", () => {
    const pcm = new Uint8Array(new Int16Array([1, -2, 3]).buffer);
    const parsed = parseWavPcm16({
      wav: wavFromPcm16({ pcm, sampleRate: 8000 }),
    });
    expect(parsed.sampleRate).toBe(8000);
    expect([...parsed.samples]).toEqual([1, -2, 3]);
  });
});
