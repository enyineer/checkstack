import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { pcm16ToBytes } from "@checkstack/voice-backend-api";
import {
  createWhisperEngine,
  parseWhisperJson,
  promptFromHints,
  WHISPER_MISSING_REASON,
  WHISPER_MODEL_MISSING_REASON,
  wavForWhisper,
  type WhisperRuntime,
} from "./whisper-engine";

const AUDIO = pcm16ToBytes({ samples: new Int16Array(8000).fill(1000) }); // 1 s

const JSON_OK = JSON.stringify({
  transcription: [
    {
      text: " Yes, I will take it.",
      tokens: [
        { text: "[_BEG_]", id: 50363, p: 0.9 },
        { text: " Yes", id: 1, p: 0.8 },
        { text: ",", id: 2, p: 0.6 },
        { text: "<|endoftext|>", id: 50256, p: 0.99 },
      ],
    },
  ],
});

function runtime(
  overrides: Partial<WhisperRuntime> = {},
): WhisperRuntime & { calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    locate: () => "/usr/bin/whisper-cli",
    run: async ({ args }) => {
      calls.push(args);
      const base = args[args.indexOf("-of") + 1]!;
      await Bun.write(`${base}.json`, JSON_OK);
      return { stdout: "", stderr: "", exitCode: 0 };
    },
    ...overrides,
  };
}

const engineWith = (rt: WhisperRuntime, ready = true) =>
  createWhisperEngine({
    runtime: rt,
    files: async () =>
      ready
        ? { "whisper-small.en": "/data/voice/models/ggml-small.en.bin" }
        : undefined,
  });

describe("parseWhisperJson", () => {
  it("returns the text and the mean probability of the real tokens only", () => {
    const parsed = parseWhisperJson({ json: JSON_OK });
    expect(parsed.text).toBe("Yes, I will take it.");
    expect(parsed.confidence).toBeCloseTo(0.7, 5);
  });

  it("treats a bracketed marker as silence", () => {
    for (const text of [" [BLANK_AUDIO]", " (silence)", " [ Silence ]"]) {
      expect(
        parseWhisperJson({
          json: JSON.stringify({ transcription: [{ text }] }),
        }),
      ).toEqual({ text: "", confidence: 0 });
    }
  });

  it("reports the segments with their offsets when whisper gives them", () => {
    const json = JSON.stringify({
      transcription: [
        {
          text: " Yes.",
          offsets: { from: 0, to: 900 },
          tokens: [{ text: " Yes", p: 0.8 }],
        },
        { text: " Go on.", tokens: [{ text: " Go", p: 0.6 }] },
        { text: "  ", tokens: [] },
      ],
    });
    expect(parseWhisperJson({ json }).segments).toEqual([
      { text: "Yes.", startMs: 0, endMs: 900 },
      { text: "Go on." },
    ]);
  });

  it("rejects output that is not whisper JSON", () => {
    expect(() => parseWhisperJson({ json: "{}" })).toThrow();
  });
});

describe("promptFromHints", () => {
  it("joins unique cleaned phrases and bounds the length", () => {
    expect(
      promptFromHints({ hints: ["yes", "Yes", "I'm on it!", "ack\nnowledge"] }),
    ).toBe("yes, Yes, I'm on it, ack nowledge");
    expect(promptFromHints({ hints: [] })).toBeUndefined();
    expect(promptFromHints({ hints: ["a".repeat(1000)] })!.length).toBe(200);
  });
});

describe("wavForWhisper", () => {
  it("makes a 16 kHz mono 16-bit WAV twice as long in samples as the 8 kHz input", () => {
    const wav = wavForWhisper({ pcm8k: AUDIO });
    const view = new DataView(wav.buffer);
    expect(String.fromCodePoint(...wav.subarray(0, 4))).toBe("RIFF");
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(32_000); // 8000 samples -> 16000 at 16 kHz (2 bytes each)
  });
});

describe("createWhisperEngine", () => {
  it("declares itself for the whisper-cpp entry, English, the default audio format", () => {
    const engine = engineWith(runtime());
    expect(engine.id).toBe("speech-whisper.whisper.cpp");
    expect(engine.label).toBe("whisper.cpp");
    expect(engine.libraryEntryId).toBe("whisper-cpp");
    expect(engine.locales).toEqual(["en", "de"]);
    expect(engine.inputFormats).toBeUndefined();
  });

  it("is unavailable while the installed entry holds no file", async () => {
    const engine = createWhisperEngine({
      runtime: runtime(),
      files: async () => ({}),
    });
    expect(await engine.checkAvailable()).toEqual({
      available: false,
      reason: WHISPER_MODEL_MISSING_REASON,
    });
  });

  it("is unavailable, with a clear reason, without the binary", async () => {
    const engine = engineWith(runtime({ locate: () => undefined }));
    expect(await engine.checkAvailable()).toEqual({
      available: false,
      reason: WHISPER_MISSING_REASON,
    });
    await expect(
      engine.transcribe({ audio: AUDIO, format: "pcm_s16le_8k", locale: "en" }),
    ).rejects.toThrow(WHISPER_MISSING_REASON);
  });

  it("is unavailable, with a clear reason, without the model", async () => {
    const engine = engineWith(runtime(), false);
    expect(await engine.checkAvailable()).toEqual({
      available: false,
      reason: WHISPER_MODEL_MISSING_REASON,
    });
    await expect(
      engine.transcribe({ audio: AUDIO, format: "pcm_s16le_8k", locale: "en" }),
    ).rejects.toThrow(WHISPER_MODEL_MISSING_REASON);
  });

  it("runs whisper-cli with an argument array, the model, the hints and a 16 kHz WAV", async () => {
    const rt = runtime();
    let wavHeader = "";
    const wrapped: WhisperRuntime = {
      ...rt,
      run: async (args) => {
        wavHeader = String.fromCodePoint(
          ...(await readFile(args.args[args.args.indexOf("-f") + 1]!)).subarray(
            0,
            4,
          ),
        );
        return rt.run(args);
      },
    };
    const result = await engineWith(wrapped).transcribe({
      audio: AUDIO,
      format: "pcm_s16le_8k",
      locale: "en-US",
      hints: ["yes", "acknowledge"],
    });
    expect(result.text).toBe("Yes, I will take it.");
    expect(result.language).toBe("en");
    expect(wavHeader).toBe("RIFF");
    const args = rt.calls[0]!;
    expect(args[args.indexOf("-m") + 1]).toBe(
      "/data/voice/models/ggml-small.en.bin",
    );
    expect(args[args.indexOf("-l") + 1]).toBe("en");
    expect(args[args.indexOf("--prompt") + 1]).toBe("yes, acknowledge");
  });

  it("surfaces a failing subprocess and refuses other languages and oversized audio", async () => {
    const failing = engineWith(
      runtime({
        run: async () => ({ stdout: "", stderr: "bad model", exitCode: 3 }),
      }),
    );
    await expect(
      failing.transcribe({
        audio: AUDIO,
        format: "pcm_s16le_8k",
        locale: "en",
      }),
    ).rejects.toThrow("exit 3");
    const engine = engineWith(runtime());
    await expect(
      engine.transcribe({ audio: AUDIO, format: "pcm_s16le_8k", locale: "de" }),
    ).rejects.toThrow("English only");
    await expect(
      engine.transcribe({
        audio: new Uint8Array(8000 * 2 * 60),
        format: "pcm_s16le_8k",
        locale: "en",
      }),
    ).rejects.toThrow("too long");
    await expect(
      engine.transcribe({ audio: AUDIO, format: "g711_ulaw_8k", locale: "en" }),
    ).rejects.toThrow("Unsupported");
  });

  it("understands German only with a model for many languages, and passes the call's language", async () => {
    const rt = runtime();
    const multilingual = createWhisperEngine({
      runtime: rt,
      files: async () => ({ "whisper-base": "/m/ggml-base.bin" }),
    });
    expect(await multilingual.understands!({ locale: "de-DE" })).toBe(true);
    const heard = await multilingual.transcribe({
      audio: AUDIO,
      format: "pcm_s16le_8k",
      locale: "de",
    });
    expect(heard.language).toBe("de");
    expect(rt.calls[0]![rt.calls[0]!.indexOf("-l") + 1]).toBe("de");

    const english = engineWith(runtime());
    expect(await english.understands!({ locale: "de" })).toBe(false);
    expect(await english.understands!({ locale: "en" })).toBe(true);
  });
});

describe("recognition hints in German", () => {
  it("keeps umlauts and ß in the initial prompt", () => {
    expect(
      promptFromHints({ hints: ["ich übernehme", "Schließen", "Prüfung?"] }),
    ).toBe("ich übernehme, Schließen, Prüfung");
  });
});
