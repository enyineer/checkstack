import {
  matchingPronunciations,
  pcm16ToBytes,
  TELEPHONY_SAMPLE_RATE,
  type PronunciationOverride,
  type SynthesizeArgs,
  type TtsEngine,
  type TtsResult,
} from "@checkstack/voice-backend-api";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import type { EspeakPhonemizeFn } from "./espeak-phonemizer";
import { GERMAN_PRONUNCIATIONS } from "./german-pronunciations";
import {
  piperWebRuntime,
  ttsThreads,
  type PiperRuntime,
  type PiperSession,
} from "./onnx-runtime";
import {
  PIPER_ENTRY_ID,
  PIPER_VOICES,
  piperConfigArtifact,
  piperModelArtifact,
} from "./piper-voices";
import { floatToPcm16, resampleFloat, trimSilence } from "./resample";

/**
 * German text to speech with Piper (VITS) models on onnxruntime-web. The
 * phonemes come from the eSpeak NG program the speech library installed, run
 * as a separate process; the model turns their ids into a waveform that is
 * resampled to the 8 kHz of a phone line.
 */

const ConfigSchema = z.object({
  audio: z.object({ sample_rate: z.number().int().positive() }),
  espeak: z.object({ voice: z.string().min(2).max(16) }),
  inference: z.object({
    noise_scale: z.number(),
    length_scale: z.number(),
    noise_w: z.number(),
  }),
  phoneme_id_map: z.record(z.string(), z.array(z.number().int())),
  vowel_clusters: z.array(z.array(z.string())).optional(),
});
export type PiperConfig = z.infer<typeof ConfigSchema>;

/**
 * Phoneme ids as Piper builds them: start, then each symbol followed by the
 * padding, then end. Symbols the model lacks are dropped; the diphthongs a
 * newer model was trained on as ONE symbol are joined.
 */
export function piperIds({
  phonemes,
  config,
}: {
  phonemes: string;
  config: Pick<PiperConfig, "phoneme_id_map" | "vowel_clusters">;
}): number[] {
  const map = config.phoneme_id_map;
  const pad = map._ ?? [0];
  const clusters = new Set(
    (config.vowel_clusters ?? []).map((cluster) => cluster.join("")),
  );
  const ids: number[] = [...(map["^"] ?? [1]), ...pad];
  const chars = [...phonemes.normalize("NFD")];
  for (let index = 0; index < chars.length; index++) {
    let symbol = chars[index]!;
    const pair = symbol + (chars[index + 1] ?? "");
    if (clusters.has(pair) && map[pair]) {
      symbol = pair;
      index++;
    }
    const found = map[symbol];
    if (found) ids.push(...found, ...pad);
  }
  ids.push(...(map.$ ?? [2]));
  return ids;
}

/** One piece of the text: words for eSpeak NG, or phonemes to use as they are. */
type Piece = { phonemes: string } | { text: string };

const escape = ({ value }: { value: string }) =>
  value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/**
 * Words with a pronunciation replaced: `ipa` by its phonemes (standard IPA,
 * used as written), `respelling` by its words. Later entries of a word win.
 */
export function piperPieces({
  text,
  pronunciations,
}: {
  text: string;
  pronunciations: readonly PronunciationOverride[];
}): Piece[] {
  const byWord = new Map(
    pronunciations.map((entry) => [entry.word.toLowerCase(), entry]),
  );
  const words = [...byWord.keys()].toSorted((a, b) => b.length - a.length);
  if (words.length === 0) return [{ text }];
  const pattern = new RegExp(
    String.raw`(?<![\p{L}\p{N}])(${words.map((word) => escape({ value: word })).join("|")})(?![\p{L}\p{N}])`,
    "giu",
  );
  const pieces: Piece[] = [];
  let pending = "";
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    pending += text.slice(cursor, match.index);
    const entry = byWord.get(match[1]!.toLowerCase())!;
    if (entry.kind === "ipa") {
      if (pending.trim() !== "") pieces.push({ text: pending });
      pending = "";
      pieces.push({ phonemes: entry.value.replaceAll(/[/[\]]/g, "") });
    } else pending += entry.value;
    cursor = match.index + match[0].length;
  }
  pending += text.slice(cursor);
  if (pending.trim() !== "") pieces.push({ text: pending });
  return pieces;
}

export interface PiperEngineOptions {
  /** Absolute paths of the installed files by artifact id, or undefined while they are not on this pod. */
  files: () => Promise<Record<string, string> | undefined>;
  missingReason: string;
  /** eSpeak NG's own IPA notation (`createEspeakPhonemizer({ notation: "espeak" })`). */
  phonemize: EspeakPhonemizeFn;
  runtime?: PiperRuntime;
  threads?: number;
  log?: (message: string) => void;
}

const DEFAULT_VOICE = PIPER_VOICES[0]!.id;
const GERMAN = /^de([-_][A-Za-z]{2})?$/i;

export function createPiperEngine({
  files,
  missingReason,
  phonemize,
  runtime = piperWebRuntime,
  threads = ttsThreads(),
  log = () => {},
}: PiperEngineOptions): TtsEngine {
  interface Loaded {
    session: PiperSession;
    config: PiperConfig;
  }
  // Pod-local on purpose: the models this process has loaded, rebuilt on demand.
  const loaded = new Map<string, Promise<Loaded>>();
  let queue: Promise<unknown> = Promise.resolve();

  async function load({ voice }: { voice: string }): Promise<Loaded> {
    const paths = await files();
    if (!paths) throw new Error(missingReason);
    const modelPath = paths[piperModelArtifact(voice)];
    const configPath = paths[piperConfigArtifact(voice)];
    if (!modelPath || !configPath)
      throw new Error(`The voice "${voice}" is not installed`);
    const key = `${modelPath}\u0000${configPath}`;
    let found = loaded.get(key);
    if (!found) {
      found = (async () => {
        const started = performance.now();
        const [session, raw] = await Promise.all([
          runtime.createSession({ modelPath, threads }),
          readFile(configPath, "utf8"),
        ]);
        log(
          `Piper "${voice}" loaded in ${Math.round(performance.now() - started)} ms`,
        );
        return { session, config: ConfigSchema.parse(JSON.parse(raw)) };
      })();
      loaded.set(key, found);
      found.catch(() => loaded.delete(key));
    }
    return found;
  }

  async function speak({
    text,
    locale,
    voice = DEFAULT_VOICE,
    pronunciations,
  }: SynthesizeArgs): Promise<TtsResult> {
    if (!GERMAN.test(locale))
      throw new Error(`Piper speaks German only, not "${locale}"`);
    const { session, config } = await load({ voice });
    const parts: string[] = [];
    for (const piece of piperPieces({
      text,
      pronunciations: [
        ...matchingPronunciations({
          text,
          pronunciations: GERMAN_PRONUNCIATIONS,
        }),
        ...(pronunciations ?? []),
      ],
    })) {
      parts.push(
        "phonemes" in piece
          ? piece.phonemes
          : await phonemize({
              text: piece.text.trim(),
              language: config.espeak.voice,
            }),
      );
    }
    const ids = piperIds({ phonemes: parts.join(" "), config });
    if (ids.length <= 3)
      return {
        audio: new Uint8Array(0),
        format: "pcm_s16le_8k",
        durationMs: 0,
      };
    const { noise_scale, length_scale, noise_w } = config.inference;
    const sampleRate = config.audio.sample_rate;
    const wave = await session.run({
      ids,
      scales: [noise_scale, length_scale, noise_w],
    });
    const trimmed = trimSilence({ samples: wave, sampleRate });
    const pcm = floatToPcm16({
      samples: resampleFloat({ samples: trimmed, from: sampleRate }),
    });
    return {
      audio: pcm16ToBytes({ samples: pcm }),
      format: "pcm_s16le_8k",
      durationMs: Math.round((pcm.length / TELEPHONY_SAMPLE_RATE) * 1000),
    };
  }

  return {
    id: PIPER_ENTRY_ID,
    label: "Piper",
    libraryEntryId: PIPER_ENTRY_ID,
    locales: ["de"],
    voices: PIPER_VOICES.map(({ id, label }) => ({ id, label })),
    precedence: 15,
    chunked: true,
    pronunciations: GERMAN_PRONUNCIATIONS,
    async checkAvailable() {
      return (await files())
        ? { available: true as const }
        : { available: false as const, reason: missingReason };
    },
    // One text at a time through the session, in call order.
    synthesize: (args) => {
      const run = queue.then(
        () => speak(args),
        () => speak(args),
      );
      queue = run.catch(() => {});
      return run;
    },
  };
}
