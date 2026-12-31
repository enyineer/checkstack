import { describe, expect, it } from "bun:test";
import type { TtsResult } from "@checkstack/voice-backend-api";
import { fillerPhrases } from "@checkstack/voice-common";
import { callFillers, previewFillers } from "./call-fillers";

const audio: TtsResult = {
  audio: new Uint8Array(2),
  format: "pcm_s16le_8k",
  durationMs: 1,
};
const de = fillerPhrases({ locale: "de" })!;

describe("callFillers", () => {
  it("is text alone for a provider that speaks itself", () => {
    const fillers = callFillers({ phrases: de });
    expect(fillers?.first).toEqual(de.first.map((text) => ({ text })));
    expect(fillers?.longer).toHaveLength(2);
  });

  it("holds only the phrases whose audio is ready", () => {
    const fillers = callFillers({
      phrases: de,
      ready: ({ text }) => (text === de.first[0] ? undefined : audio),
    });
    expect(fillers?.first).toHaveLength(3);
    expect(fillers?.first[0]).toEqual({ text: de.first[1]!, audio });
  });

  it("drops a list too small to vary", () => {
    const fillers = callFillers({
      phrases: de,
      ready: ({ text }) =>
        de.first.includes(text) || text === de.longer[0] ? audio : undefined,
    });
    expect(fillers?.longer).toEqual([]);
  });

  it("is nothing when no first phrase is ready", () => {
    expect(callFillers({ phrases: de, ready: () => undefined })).toBeUndefined();
  });
});

describe("previewFillers", () => {
  it("speaks every phrase of the language with the call's voice, with pauses", async () => {
    const asked: string[] = [];
    const preview = await previewFillers({
      language: "de",
      tts: {
        synthesize: async ({ text, locale }) => {
          asked.push(`${locale}:${text}`);
          return audio;
        },
      },
    });
    expect(asked).toEqual(
      [...de.first, ...de.longer].map((text) => `de:${text}`),
    );
    expect(preview?.phrases).toHaveLength(6);
    const wav = Buffer.from(preview!.audioBase64, "base64");
    // 44 bytes of header, six times the phrase and the pause.
    expect(wav.byteLength).toBe(44 + 6 * (2 + 700 * 16));
  });
});
