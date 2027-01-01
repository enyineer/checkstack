// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- every project that compiles this file needs the declaration of the untyped misaki-js package
/// <reference path="./misaki-js.d.ts" />
import {
  matchingPronunciations,
  pcm16ToBytes,
  TELEPHONY_SAMPLE_RATE,
  type SynthesizeArgs,
  type TtsEngine,
  type PronunciationOverride,
  type TtsResult,
} from "@checkstack/voice-backend-api";
import { extractErrorMessage } from "@checkstack/common";
import { DEFAULT_PRONUNCIATIONS } from "./default-pronunciations";
import { ipaToPhonemes, segmentsOf, type SpeechSegment } from "./segments";
import {
  createWorkerRuntime,
  ttsThreads,
  type OnnxRuntime,
  type TtsSession,
} from "./onnx-runtime";
import type { EspeakPhonemizeFn } from "./espeak-phonemizer";
import type { KokoroPhonemizer } from "./models";
import { floatToPcm16, resampleFloat, trimSilence } from "./resample";

/**
 * A text-to-speech engine over an ONNX model of the StyleTTS2 family (Kokoro,
 * Kitten TTS): grapheme-to-phoneme with misaki-js (Apache-2.0, no espeak),
 * phonemes to token ids, a voice style vector chosen by the token count, and a
 * 24 kHz waveform that is trimmed and resampled to the 8 kHz of a phone line.
 *
 * The model loads once per pod, on first use, and stays warm while it is used;
 * a model nobody spoke with for a while is released, so that a second voice (a
 * German and an English one) does not stay in memory for good. Inference runs
 * one text at a time (the session is not re-entrant); the model's own worker
 * threads provide the parallelism.
 */

/** Longest token sequence the models take (style vectors exist for 0..509). */
export const MAX_TOKENS = 509;
export const MODEL_SAMPLE_RATE = 24_000;
/** How long an unused model stays loaded. Loading it again takes under a second. */
export const IDLE_UNLOAD_MS = 15 * 60_000;
const STYLE_SIZE = 256;
/** The speeds these models speak naturally enough at (the model's `speed` input). */
const SPEED_RANGE = { min: 0.7, max: 1.3 };

/** What is different between the model families. */
export interface OnnxTtsSpec {
  id: string;
  label: string;
  precedence: number;
  defaultVoice: string;
  /** Voice ids the model offers (for the error message of an unknown one). */
  voiceIds: readonly string[];
  /** How a voice's text becomes phonemes. Absent: the American English dictionary. */
  phonemizerOf?: (args: { voice: string }) => KokoroPhonemizer;
  /** The languages the engine is picked for. Absent: English. */
  locales?: readonly string[];
  /** The built-in words of the engine. Absent: the English ones. */
  pronunciations?: readonly PronunciationOverride[];
  /** How the IPA of a pronunciation becomes the model's symbols. Absent: the English conversion. */
  ipaToPhonemes?: (args: { ipa: string }) => string;
  /**
   * Raise it when this code makes the same text sound different, so that audio
   * stored by an earlier version is rendered again instead of reused.
   */
  soundVersion?: string;
  /** A last pass over the phonemes of a whole text. */
  finishPhonemes?: (args: { phonemes: string }) => string;
  readVocab(args: {
    files: Record<string, string>;
  }): Promise<ReadonlyMap<string, number>>;
  /** The style table of a voice: one 256 float vector per token count. */
  readVoice(args: {
    files: Record<string, string>;
    voice: string;
  }): Promise<Float32Array>;
}

export interface OnnxTtsEngineOptions {
  spec: OnnxTtsSpec;
  /** Absolute paths of the installed files by artifact id, or undefined while they are not on this pod. */
  files: () => Promise<Record<string, string> | undefined>;
  /** Why the engine is unusable when `files` has nothing. */
  missingReason: string;
  runtime?: OnnxRuntime;
  phonemize?: PhonemizeFn;
  /** Text to phonemes through the eSpeak NG program, for the voices of other languages. Absent: those voices are refused. */
  espeakPhonemize?: EspeakPhonemizeFn;
  threads?: number;
  /** Release the model after this long without a text. */
  idleUnloadMs?: number;
  log?: (message: string) => void;
}

export type OnnxTtsEngine = TtsEngine & {
  /** Load the model now instead of at the first prompt. */
  warm(): Promise<void>;
};

/** The English dictionary of the grapheme-to-phoneme: American ("us") or British ("gb"). */
export type EnglishVariant = "us" | "gb";

/** Text to phonemes in an English dictionary (American by default). */
export type PhonemizeFn = (args: {
  text: string;
  variant?: EnglishVariant;
}) => Promise<string>;

// Pod-local on purpose: the loaded dictionaries of this process, rebuilt on demand.
const misaki = new Map<EnglishVariant, (text: string) => string>();

/** The default grapheme-to-phoneme: misaki-js over the lexicons of the package. */
export const misakiPhonemize: PhonemizeFn = async ({
  text,
  variant = "us",
}) => {
  let convert = misaki.get(variant);
  if (!convert) {
    const module = await import("misaki-js");
    convert = await module.fromDir()(variant);
    misaki.set(variant, convert);
  }
  return convert(text);
};

/** Phonemes of the segments: words through the G2P, phoneme segments as they are. */
export async function phonemesOf({
  segments,
  phonemize,
}: {
  segments: readonly SpeechSegment[];
  phonemize: (args: { text: string }) => Promise<string>;
}): Promise<string> {
  const parts: string[] = [];
  for (const segment of segments) {
    parts.push(
      segment.kind === "phonemes"
        ? segment.phonemes
        : await phonemize({ text: segment.text.trim() }),
    );
  }
  return parts.join(" ");
}

/** Token ids of phonemes: characters the vocabulary does not know are dropped; 0 pads both ends. */
export function tokenIds({
  phonemes,
  vocab,
}: {
  phonemes: string;
  vocab: ReadonlyMap<string, number>;
}): number[] {
  const ids: number[] = [];
  for (const char of phonemes) {
    const id = vocab.get(char);
    if (id !== undefined) ids.push(id);
  }
  return [0, ...ids.slice(0, MAX_TOKENS), 0];
}

/** The style vector for an utterance of `tokens` tokens (not counting the padding). */
export function styleFor({
  table,
  tokens,
}: {
  table: Float32Array;
  tokens: number;
}): Float32Array {
  const rows = Math.floor(table.length / STYLE_SIZE);
  const row = Math.min(Math.max(tokens, 0), rows - 1);
  return table.slice(row * STYLE_SIZE, (row + 1) * STYLE_SIZE);
}

const LOCALE = /^en([-_][A-Za-z]{2})?$/;
const ENGLISH_US: KokoroPhonemizer = { engine: "misaki", variant: "us" };

/** How long the installed-files lookup is reused (it reads the database and the disk). */
const FILES_TTL_MS = 3000;

export function createOnnxTtsEngine({
  spec,
  files: lookup,
  missingReason,
  runtime = createWorkerRuntime(),
  phonemize = misakiPhonemize,
  espeakPhonemize,
  threads = ttsThreads(),
  idleUnloadMs = IDLE_UNLOAD_MS,
  log = () => {},
}: OnnxTtsEngineOptions): OnnxTtsEngine {
  const builtIn = spec.pronunciations ?? DEFAULT_PRONUNCIATIONS;
  interface Loaded {
    key: string;
    session: TtsSession;
    vocab: ReadonlyMap<string, number>;
    voices: Map<string, Float32Array>;
    paths: Record<string, string>;
  }
  let loading: Promise<Loaded> | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  // Pod-local on purpose: this is the state of THIS pod's disk, never shared data.
  let known:
    { at: number; value: Record<string, string> | undefined } | undefined;
  const files = async () => {
    if (known && Date.now() - known.at < FILES_TTL_MS) return known.value;
    known = { at: Date.now(), value: await lookup() };
    return known.value;
  };

  async function load(): Promise<Loaded> {
    const paths = await files();
    if (!paths) throw new Error(missingReason);
    const key = JSON.stringify(paths);
    const current = loading ? await loading.catch(() => {}) : undefined;
    if (current && current.key === key && !current.session.hasEnded?.())
      return current;
    // Other files (a new install) or a model whose thread died: the old one goes.
    if (current) await current.session.release?.();
    loading = (async () => {
      const started = performance.now();
      const modelPath = paths.model;
      if (!modelPath)
        throw new Error(`${spec.label}: the model file is not installed`);
      const [session, vocab] = await Promise.all([
        runtime.createSession({ modelPath, threads }),
        spec.readVocab({ files: paths }),
      ]);
      log(
        `${spec.label} loaded in ${Math.round(performance.now() - started)} ms (${threads} thread(s))`,
      );
      return {
        key,
        session,
        vocab,
        voices: new Map<string, Float32Array>(),
        paths,
      };
    })();
    loading.catch(() => {
      loading = undefined;
    });
    return loading;
  }

  async function voiceTable({
    loaded,
    voice,
  }: {
    loaded: Loaded;
    voice: string;
  }): Promise<Float32Array> {
    const known = loaded.voices.get(voice);
    if (known) return known;
    if (!spec.voiceIds.includes(voice)) {
      throw new Error(
        `${spec.label} has no voice "${voice}". Choose one of: ${spec.voiceIds.join(", ")}.`,
      );
    }
    const table = await spec.readVoice({ files: loaded.paths, voice });
    loaded.voices.set(voice, table);
    return table;
  }

  /** Serialize inference: one text at a time through the session. */
  function exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.catch(() => {});
    return run;
  }

  let idle: ReturnType<typeof setTimeout> | undefined;
  /** (Re)start the clock of the idle release. It runs in the queue, never during an inference. */
  function armIdleUnload(): void {
    clearTimeout(idle);
    idle = setTimeout(() => {
      void exclusive(async () => {
        const current = loading;
        loading = undefined;
        const loaded = await current?.catch(() => {});
        if (!loaded) return;
        await loaded.session.release?.();
        log(`${spec.label} released after being unused`);
      });
    }, idleUnloadMs);
    idle.unref?.();
  }

  async function speak({
    text,
    locale,
    voice,
    speed = 1,
    pronunciations,
  }: SynthesizeArgs): Promise<TtsResult> {
    const chosen = voice ?? spec.defaultVoice;
    const route = spec.phonemizerOf?.({ voice: chosen }) ?? ENGLISH_US;
    // The voice decides the language; "en" is also what a preview sends for any voice.
    const spoken =
      route.engine === "espeak" ? route.language.split("-")[0]! : "en";
    if (
      !LOCALE.test(locale) &&
      locale.split(/[-_]/)[0]!.toLowerCase() !== spoken
    )
      throw new Error(
        spoken === "en"
          ? `${spec.label} speaks English only, not "${locale}"`
          : `${spec.label} voice "${chosen}" speaks ${spoken}, not "${locale}"`,
      );
    if (route.engine === "espeak" && !espeakPhonemize)
      throw new Error(`${spec.label} cannot speak "${chosen}" here.`);
    const loaded = await load();
    // The platform passes the administrator's words that occur in the text; the built-in ones come first.
    const segments = segmentsOf({
      text,
      pronunciations: [
        ...matchingPronunciations({
          text,
          pronunciations: builtIn,
        }),
        ...(pronunciations ?? []),
      ],
      toPhonemes: spec.ipaToPhonemes ?? ipaToPhonemes,
    });
    const joined = await phonemesOf({
      segments,
      phonemize: ({ text: part }) =>
        route.engine === "espeak"
          ? espeakPhonemize!({ text: part, language: route.language })
          : phonemize({ text: part, variant: route.variant }),
    });
    const phonemes =
      spec.finishPhonemes?.({ phonemes: joined }) ?? joined;
    const ids = tokenIds({ phonemes, vocab: loaded.vocab });
    if (ids.length <= 2)
      return {
        audio: new Uint8Array(0),
        format: "pcm_s16le_8k",
        durationMs: 0,
      };
    const table = await voiceTable({
      loaded,
      voice: chosen,
    });
    const style = styleFor({ table, tokens: ids.length - 2 });
    const wave = await loaded.session
      .run({ ids, style, speed })
      .catch(async (error: unknown) => {
        if (!loaded.session.hasEnded?.()) throw error;
        // The model's thread died: load it again and say this sentence once more.
        log(`${spec.label} is loaded again: ${extractErrorMessage(error)}`);
        const again = await load();
        return again.session.run({ ids, style, speed });
      });
    const trimmed = trimSilence({
      samples: wave,
      sampleRate: MODEL_SAMPLE_RATE,
    });
    const pcm = floatToPcm16({
      samples: resampleFloat({ samples: trimmed, from: MODEL_SAMPLE_RATE }),
    });
    return {
      audio: pcm16ToBytes({ samples: pcm }),
      format: "pcm_s16le_8k",
      durationMs: Math.round((pcm.length / TELEPHONY_SAMPLE_RATE) * 1000),
    };
  }

  return {
    id: spec.id,
    label: spec.label,
    libraryEntryId: spec.id,
    locales: spec.locales ?? ["en"],
    precedence: spec.precedence,
    chunked: true,
    ...(spec.soundVersion !== undefined && {
      soundVersion: async () => spec.soundVersion!,
    }),
    speedRange: SPEED_RANGE,
    pronunciations: builtIn,
    async checkAvailable() {
      return (await files())
        ? { available: true as const }
        : { available: false as const, reason: missingReason };
    },
    warm: async () => {
      await load();
      armIdleUnload();
    },
    // In call order: the platform starts the next chunk while the previous one runs, and the
    // chunks must come out in that order (the first words are heard first).
    synthesize: (args: SynthesizeArgs) =>
      exclusive(async () => {
        clearTimeout(idle);
        try {
          return await speak(args);
        } finally {
          armIdleUnload();
        }
      }),
  };
}
