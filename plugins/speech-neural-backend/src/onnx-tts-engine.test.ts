import { describe, expect, it } from "bun:test";
import {
  createOnnxTtsEngine,
  MAX_TOKENS,
  phonemesOf,
  styleFor,
  tokenIds,
  type OnnxTtsSpec,
} from "./onnx-tts-engine";
import { kokoroSpec } from "./models";
import type { OnnxRuntime } from "./onnx-runtime";
import { resampleFloat, trimSilence } from "./resample";

const VOCAB = new Map<string, number>(
  [..."abcdefghijklmnopqrstuvwxyz ,.".split("").entries()].map(([i, ch]) => [
    ch,
    i + 1,
  ]),
);

function setup({
  installed = true,
  idleUnloadMs,
}: { installed?: boolean; idleUnloadMs?: number } = {}) {
  const files = installed ? { model: "/m.onnx" } : undefined;
  const runs: Array<{
    ids: readonly number[];
    style: Float32Array;
    speed: number;
  }> = [];
  let sessions = 0;
  let released = 0;
  /** The thread of the current model dies in the next run. */
  let dying = false;
  const runtime: OnnxRuntime = {
    async createSession() {
      sessions++;
      let ended = false;
      return {
        hasEnded: () => ended,
        release: async () => {
          released++;
        },
        // 24 kHz: 100 ms of silence, then 20 ms of a tone per token, then silence.
        async run({ ids, style, speed }) {
          if (dying) {
            dying = false;
            ended = true;
          }
          if (ended) throw new Error("The speech model thread ended");
          runs.push({ ids, style, speed });
          const out = new Float32Array(2400 + ids.length * 480 + 2400);
          for (let i = 2400; i < out.length - 2400; i++)
            out[i] = 0.5 * Math.sin(i / 6);
          return out;
        },
      };
    },
  };
  const spec: OnnxTtsSpec = {
    id: "fake",
    label: "Fake",
    precedence: 1,
    defaultVoice: "a",
    voiceIds: ["a", "b"],
    readVocab: async () => VOCAB,
    // 3 style rows of 256 floats; row r is filled with the value r (+ 10 for voice b).
    readVoice: async ({ voice }) =>
      Float32Array.from(
        { length: 3 * 256 },
        (_, i) => Math.floor(i / 256) + (voice === "b" ? 10 : 0),
      ),
  };
  const engine = createOnnxTtsEngine({
    spec,
    files: async () => files,
    missingReason: "not installed",
    runtime,
    phonemize: async ({ text }) => text.toLowerCase(),
    threads: 1,
    ...(idleUnloadMs === undefined ? {} : { idleUnloadMs }),
  });
  return {
    engine,
    runs,
    sessions: () => sessions,
    released: () => released,
    die: () => void (dying = true),
  };
}

describe("onnx tts engine", () => {
  it("reports why it is unavailable until the files are installed", async () => {
    const { engine } = setup({ installed: false });
    expect(await engine.checkAvailable()).toEqual({
      available: false,
      reason: "not installed",
    });
    await expect(
      engine.synthesize({ text: "hi", locale: "en" }),
    ).rejects.toThrow("not installed");
    expect((await setup().engine.checkAvailable()).available).toBe(true);
  });

  it("speaks 8 kHz telephone audio, trimmed of the model's leading and trailing silence", async () => {
    const { engine } = setup();
    const result = await engine.synthesize({ text: "hello", locale: "en" });
    expect(result.format).toBe("pcm_s16le_8k");
    // 5 tokens + 2 padding = 7 * 20 ms of tone plus 30 ms padding on each side.
    expect(result.durationMs).toBeGreaterThan(150);
    expect(result.durationMs).toBeLessThan(260);
    expect(result.audio.byteLength).toBe(Math.round(result.durationMs * 8) * 2);
  });

  it("loads the model again when its thread died, and still says the sentence", async () => {
    const { engine, sessions, die } = setup();
    await engine.synthesize({ text: "one", locale: "en" });
    die();
    const result = await engine.synthesize({ text: "two", locale: "en" });
    expect(result.durationMs).toBeGreaterThan(0);
    await engine.synthesize({ text: "three", locale: "en" });
    expect(sessions()).toBe(2);
  });

  it("releases a model nobody used for a while, and loads it again for the next text", async () => {
    const { engine, sessions, released } = setup({ idleUnloadMs: 20 });
    await engine.synthesize({ text: "one", locale: "en" });
    expect(released()).toBe(0);
    await Bun.sleep(60);
    expect(released()).toBe(1);
    const again = await engine.synthesize({ text: "two", locale: "en" });
    expect(again.durationMs).toBeGreaterThan(0);
    expect(sessions()).toBe(2);
  });

  it("loads the model once and keeps it warm", async () => {
    const { engine, sessions } = setup();
    await Promise.all([
      engine.synthesize({ text: "one", locale: "en" }),
      engine.synthesize({ text: "two", locale: "en-US" }),
    ]);
    await engine.synthesize({ text: "three", locale: "en" });
    expect(sessions()).toBe(1);
  });

  it("hands the speed to the model, and declares which it takes", async () => {
    const { engine, runs } = setup();
    expect(engine.speedRange).toEqual({ min: 0.7, max: 1.3 });
    await engine.synthesize({ text: "hi", locale: "en" });
    await engine.synthesize({ text: "hi", locale: "en", speed: 0.8 });
    expect(runs.map((run) => run.speed)).toEqual([1, 0.8]);
  });

  it("picks the style row by token count and the voice by name", async () => {
    const { engine, runs } = setup();
    await engine.synthesize({ text: "hi", locale: "en" }); // 2 tokens
    await engine.synthesize({ text: "hi", locale: "en", voice: "b" });
    expect(runs[0]!.ids).toEqual([0, VOCAB.get("h")!, VOCAB.get("i")!, 0]);
    expect(runs[0]!.style[0]).toBe(2);
    expect(runs[1]!.style[0]).toBe(12);
  });

  it("refuses another language and an unknown voice with a clear message", async () => {
    const { engine } = setup();
    await expect(
      engine.synthesize({ text: "hallo", locale: "de" }),
    ).rejects.toThrow("English only");
    await expect(
      engine.synthesize({ text: "hi", locale: "en", voice: "zz" }),
    ).rejects.toThrow("Choose one of: a, b");
  });

  describe("phonemizer routing by voice language", () => {
    function kokoroEngine({
      espeak,
    }: {
      espeak?: (args: { text: string; language: string }) => Promise<string>;
    }) {
      const misakiCalls: Array<string | undefined> = [];
      const engine = createOnnxTtsEngine({
        spec: {
          ...kokoroSpec,
          readVocab: async () => VOCAB,
          readVoice: async () => new Float32Array(3 * 256),
        },
        files: async () => ({ model: "/m" }),
        missingReason: "x",
        runtime: {
          async createSession() {
            return { run: async () => new Float32Array(4800) };
          },
        },
        phonemize: async ({ text, variant }) => {
          misakiCalls.push(variant);
          return text.toLowerCase();
        },
        ...(espeak ? { espeakPhonemize: espeak } : {}),
        threads: 1,
      });
      return { engine, misakiCalls };
    }

    it("phonemizes a British Kokoro voice (bf_, bm_) with the gb dictionary and the others with us", async () => {
      const { engine, misakiCalls } = kokoroEngine({});
      await engine.synthesize({
        text: "hello",
        locale: "en-GB",
        voice: "bf_emma",
      });
      await engine.synthesize({
        text: "hello",
        locale: "en",
        voice: "bm_fable",
      });
      await engine.synthesize({
        text: "hello",
        locale: "en-US",
        voice: "af_heart",
      });
      await engine.synthesize({ text: "hello", locale: "en" });
      expect(misakiCalls).toEqual(["gb", "gb", "us", "us"]);
    });

    it("sends a voice of another language through the eSpeak program, never misaki", async () => {
      const spoken: Array<{ text: string; language: string }> = [];
      const { engine, misakiCalls } = kokoroEngine({
        espeak: async (args) => {
          spoken.push(args);
          return "hola";
        },
      });
      const result = await engine.synthesize({
        text: "Hola",
        locale: "es",
        voice: "ef_dora",
      });
      expect(result.durationMs).toBeGreaterThan(0);
      expect(spoken).toEqual([{ text: "Hola", language: "es" }]);
      expect(misakiCalls).toEqual([]);
      // A preview sends "en" for any voice: the voice decides.
      await engine.synthesize({
        text: "Bonjour",
        locale: "en",
        voice: "ff_siwis",
      });
      expect(spoken.at(-1)).toEqual({ text: "Bonjour", language: "fr-fr" });
    });

    it("refuses a language that is not the voice's, and a non-English voice without eSpeak", async () => {
      const { engine } = kokoroEngine({ espeak: async () => "x" });
      await expect(
        engine.synthesize({ text: "hallo", locale: "de", voice: "ef_dora" }),
      ).rejects.toThrow('speaks es, not "de"');
      await expect(
        engine.synthesize({ text: "hola", locale: "es", voice: "af_heart" }),
      ).rejects.toThrow("English only");
      const { engine: bare } = kokoroEngine({});
      await expect(
        bare.synthesize({ text: "hola", locale: "es", voice: "ef_dora" }),
      ).rejects.toThrow("cannot speak");
    });
  });

  it("applies the administrator's pronunciations before the phonemes", async () => {
    const seen: string[] = [];
    const engine = createOnnxTtsEngine({
      spec: {
        id: "f",
        label: "F",
        precedence: 0,
        defaultVoice: "a",
        voiceIds: ["a"],
        readVocab: async () => VOCAB,
        readVoice: async () => new Float32Array(3 * 256),
      },
      files: async () => ({ model: "/m" }),
      missingReason: "x",
      runtime: {
        createSession: async () => ({
          run: async () => new Float32Array(4800).fill(0.3),
        }),
      },
      phonemize: async ({ text }) => {
        seen.push(text.trim());
        return text.trim().toLowerCase();
      },
      threads: 1,
    });
    await engine.synthesize({
      text: "Grafana at Kubernetes",
      locale: "en",
      pronunciations: [
        { word: "grafana", kind: "respelling", value: "grah fah na" },
      ],
    });
    // The respelling went to the G2P as words, the built-in IPA word became phonemes.
    expect(seen[0]).toBe("grah fah na at");
  });

  it("answers an empty text with no audio instead of running the model", async () => {
    const { engine, runs } = setup();
    const result = await engine.synthesize({ text: "  ?? ", locale: "en" });
    expect(runs.length).toBe(0);
    expect(result.durationMs).toBe(0);
  });

  it("serializes inference: one text at a time through the session", async () => {
    let active = 0;
    let peak = 0;
    const engine = createOnnxTtsEngine({
      spec: {
        id: "f",
        label: "F",
        precedence: 0,
        defaultVoice: "a",
        voiceIds: ["a"],
        readVocab: async () => VOCAB,
        readVoice: async () => new Float32Array(3 * 256),
      },
      files: async () => ({ model: "/m" }),
      missingReason: "x",
      runtime: {
        createSession: async () => ({
          run: async () => {
            active++;
            peak = Math.max(peak, active);
            await new Promise((resolve) => setTimeout(resolve, 5));
            active--;
            return new Float32Array(4800).fill(0.3);
          },
        }),
      },
      phonemize: async ({ text }) => text,
      threads: 1,
    });
    await Promise.all(
      ["a b", "c d", "e f"].map((text) =>
        engine.synthesize({ text, locale: "en" }),
      ),
    );
    expect(peak).toBe(1);
  });
});

describe("tokens, style and audio helpers", () => {
  it("drops phonemes the vocabulary does not know and pads with 0", () => {
    expect(tokenIds({ phonemes: "a?b", vocab: VOCAB })).toEqual([0, 1, 2, 0]);
  });
  it("caps a very long text at the model's limit", () => {
    expect(tokenIds({ phonemes: "a".repeat(1000), vocab: VOCAB }).length).toBe(
      MAX_TOKENS + 2,
    );
  });
  it("clamps the style row", () => {
    const table = Float32Array.from({ length: 2 * 256 }, (_, i) =>
      Math.floor(i / 256),
    );
    expect(styleFor({ table, tokens: 99 })[0]).toBe(1);
  });
  it("joins phoneme segments as they are and words through the G2P", async () => {
    expect(
      await phonemesOf({
        segments: [
          { kind: "text", text: " hi " },
          { kind: "phonemes", phonemes: "XY" },
        ],
        phonemize: async ({ text }) => text.toUpperCase(),
      }),
    ).toBe("HI XY");
  });
  it("trims silence and keeps a little padding", () => {
    const wave = new Float32Array(1000);
    wave.fill(0.5, 400, 600);
    const trimmed = trimSilence({ samples: wave, sampleRate: 1000, padMs: 50 });
    expect(trimmed.length).toBe(300);
  });
  it("downsamples 24 kHz to 8 kHz without aliasing a tone above the new Nyquist", () => {
    const tone = (hz: number) =>
      Float32Array.from({ length: 2400 }, (_, i) =>
        Math.sin((2 * Math.PI * hz * i) / 24_000),
      );
    const rms = (x: Float32Array) =>
      Math.sqrt(
        x.slice(200, -200).reduce((s, v) => s + v * v, 0) / (x.length - 400),
      );
    const low = resampleFloat({ samples: tone(1000), from: 24_000 });
    const high = resampleFloat({ samples: tone(9000), from: 24_000 });
    expect(low.length).toBe(800);
    expect(rms(low)).toBeGreaterThan(0.6);
    expect(rms(high)).toBeLessThan(0.05);
  });
});
