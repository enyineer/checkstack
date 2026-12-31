import { extractErrorMessage } from "@checkstack/common";
import type { CachedScope } from "@checkstack/cache-utils";
import {
  matchingPronunciations,
  type PronunciationOverride,
  type SynthesizeArgs,
  DEFAULT_AUDIO_FORMAT,
  supportsLocale,
  type AudioFormat,
  type TtsEngine,
  type TtsResult,
  type TtsSynthesizer,
} from "@checkstack/voice-backend-api";
import { chunkText } from "./tts/chunker";
import { ttsClipKey, type ClipStore } from "./tts/clip-store";
import { normalizeSpokenText } from "./tts/text-normalize";

/** A voice the engine does not list never reaches it. */
const assertVoice = ({
  engine,
  voice,
}: {
  engine: TtsEngine;
  voice: string | undefined;
}) => {
  if (voice === undefined || engine.voices === undefined) return;
  if (!engine.voices.some((declared) => declared.id === voice)) {
    throw new Error(`The engine "${engine.id}" has no voice "${voice}".`);
  }
};
const CACHE_TTL_MS = 24 * 3_600_000;

interface CachedAudio {
  audio: string;
  format: AudioFormat;
  durationMs: number;
}

export type TtsStatus =
  | { available: true; engineId: string }
  | { available: false; engineId: string | null; reason: string };

export const NO_ENGINE_REASON = "No text-to-speech engine is registered.";

/** What stored audio is keyed by: the engine and the settings it sounds by. */
const soundOf = async (engine: TtsEngine) =>
  engine.soundVersion
    ? `${engine.id}@${await engine.soundVersion()}`
    : engine.id;

/** The text of a prompt that a call fills in later (`{{variable}}`): not known when a flow is saved. */
const hasPlaceholder = ({ text }: { text: string }) => text.includes("{{");

/** Joins the pieces of a chunked prompt into one result (all pieces share the 8 kHz format). */
export function concatResults({
  pieces,
}: {
  pieces: readonly TtsResult[];
}): TtsResult {
  const size = pieces.reduce((sum, piece) => sum + piece.audio.byteLength, 0);
  const audio = new Uint8Array(size);
  let offset = 0;
  for (const piece of pieces) {
    audio.set(piece.audio, offset);
    offset += piece.audio.byteLength;
  }
  return {
    audio,
    format: pieces[0]?.format ?? "pcm_s16le_8k",
    durationMs: pieces.reduce((sum, piece) => sum + piece.durationMs, 0),
  };
}

const toCached = ({ result }: { result: TtsResult }): CachedAudio => ({
  audio: Buffer.from(result.audio).toString("base64"),
  format: result.format,
  durationMs: result.durationMs,
});
const fromCached = ({ stored }: { stored: CachedAudio }): TtsResult => ({
  audio: new Uint8Array(Buffer.from(stored.audio, "base64")),
  format: stored.format,
  durationMs: stored.durationMs,
});

export interface TtsService extends TtsSynthesizer {
  status(): Promise<TtsStatus>;
  /** Whether an available engine speaks the language (not one that merely reads it with a foreign voice). */
  speaks(args: { locale: string }): Promise<boolean>;
  /** Speak with the engine of ONE library entry (a preview of an installed voice), whatever the default is. */
  synthesizeWith(
    args: SynthesizeArgs & { entryId: string },
  ): Promise<TtsResult>;
  /** The id (qualified) of the engine that speaks for a library entry, or undefined when none is registered. */
  engineIdOfEntry(args: { entryId: string }): string | undefined;
  /**
   * Synthesize the fixed texts of a call flow ahead of time and pin their
   * clips to `owner`, so a call only synthesizes what it fills in. A text that
   * contains a `{{variable}}` is rendered only as far as its chunks are fixed;
   * an engine that speaks whole prompts leaves such a text to the call.
   */
  prerender(args: {
    owner: string;
    texts: ReadonlyArray<{ text: string; locale: string }>;
  }): Promise<{
    chunks: number;
    synthesized: number;
    skipped: boolean;
  }>;
}

/** A chunked engine failed; `remaining` is the text it has not spoken. */
class SynthesisFailed extends Error {
  constructor(
    readonly remaining: string,
    readonly cause: unknown,
  ) {
    super(extractErrorMessage(cause), { cause });
  }
}

/**
 * Text to speech over the registered engines. The highest-precedence AVAILABLE
 * engine speaks. "Available" is no promise (a saved server connection may be
 * down), so when synthesis fails the next engine speaks what is left.
 *
 * - A fast engine (a small local program, a remote server) speaks a whole prompt,
 *   which is stored as one clip.
 * - A model engine (`chunked`: a neural model) speaks in chunks of a few words:
 *   the first chunk is heard while the next is computed, each stored as a clip.
 *
 * Clips are kept in the shared storage under (engine, voice, normalized text),
 * so a fixed prompt is synthesized once for the whole cluster.
 */
export function createTtsService({
  engines,
  cache,
  preferred = async () => {},
  voiceFor = async () => {},
  speedFor = async () => {},
  pronunciations = async () => [],
  clips,
  log,
}: {
  /** Told about an engine that failed and was passed over. */
  log?: (message: string) => void;
  engines: () => readonly TtsEngine[];
  cache: Pick<CachedScope, "wrap">;
  /** The library ENTRY id the administrator chose for a locale (library default); its engine is tried first. */
  preferred?: (args: { locale: string }) => Promise<string | undefined>;
  /** The voice the administrator chose for a library entry, when the call names none. */
  voiceFor?: (args: { entryId: string }) => Promise<string | undefined>;
  /** The saved speed of a voice of a library entry (`voiceId` absent: of the selected voice). */
  speedFor?: (args: {
    /** Of the text being spoken. */
    locale: string;
    entryId: string;
    voiceId: string | undefined;
  }) => Promise<number | undefined>;
  /** The administrator's own pronunciations (part of the clip key, so a change re-renders). */
  pronunciations?: () => Promise<readonly PronunciationOverride[]>;
  /** The shared clip storage; without it (or while it is unconfigured) chunks use the shared cache. */
  clips?: ClipStore;
}): TtsService {
  /** The engines in the order they are tried: those that speak the language first, the chosen entry's engine before the rest. */
  const ranked = async ({ locale }: { locale: string }) => {
    const byPriority = engines().toSorted(
      (a, b) => (b.precedence ?? 0) - (a.precedence ?? 0),
    );
    const speaking = byPriority.filter((engine) =>
      supportsLocale({ declared: engine.locales, locale }),
    );
    const others = byPriority.filter((engine) => !speaking.includes(engine));
    const chosen = await preferred({ locale }).catch(() => {});
    const first =
      chosen === undefined
        ? undefined
        : speaking.find((engine) => engine.libraryEntryId === chosen);
    return first
      ? [first, ...speaking.filter((engine) => engine !== first), ...others]
      : [...speaking, ...others];
  };

  const voiceOf = async ({ engine }: { engine: TtsEngine }) =>
    engine.libraryEntryId === undefined
      ? undefined
      : voiceFor({ entryId: engine.libraryEntryId });

  /**
   * The speed to pass to an engine: the requested one, else the saved one,
   * clamped to the engine's range. Undefined for the normal speed and for an
   * engine that cannot change its speed, which is never given one.
   */
  const speedOf = async ({
    engine,
    voice,
    locale,
    requested,
  }: {
    engine: TtsEngine;
    voice: string | undefined;
    locale: string;
    requested: number | undefined;
  }): Promise<number | undefined> => {
    const range = engine.speedRange;
    if (!range) return;
    const wanted =
      requested ??
      (engine.libraryEntryId === undefined
        ? undefined
        : await speedFor({
            entryId: engine.libraryEntryId,
            voiceId: voice,
            locale,
          }));
    if (wanted === undefined || !Number.isFinite(wanted)) return;
    const speed = Math.min(range.max, Math.max(range.min, wanted));
    return speed === 1 ? undefined : speed;
  };

  /** What an engine returns must be a format it declared (the platform plays no other). */
  const assertFormat = ({
    engine,
    result,
  }: {
    engine: TtsEngine;
    result: TtsResult;
  }): TtsResult => {
    const declared = engine.outputFormats ?? [DEFAULT_AUDIO_FORMAT];
    if (!declared.includes(result.format)) {
      throw new Error(
        `The engine "${engine.id}" returned "${result.format}" audio, which it does not declare.`,
      );
    }
    return result;
  };

  async function pick({ locale = "en" }: { locale?: string } = {}): Promise<
    | { engine: TtsEngine }
    | { engine: undefined; reason: string; engineId: string | null }
  > {
    const list = await ranked({ locale });
    if (list.length === 0)
      return { engine: undefined, reason: NO_ENGINE_REASON, engineId: null };
    let first: { id: string; reason: string } | undefined;
    for (const engine of list) {
      const check = await engine.checkAvailable();
      if (check.available) return { engine };
      first ??= { id: engine.id, reason: check.reason };
    }
    return { engine: undefined, reason: first!.reason, engineId: first!.id };
  }

  const inflight = new Map<string, Promise<TtsResult>>();

  /** One chunk of a chunked engine: the shared clip, else synthesized (once per pod at a time) and stored. */
  async function chunkAudio({
    engine,
    chunk,
    locale,
    voice,
    speed,
    overrides,
  }: {
    engine: TtsEngine;
    chunk: string;
    locale: string;
    voice: string | undefined;
    /** From {@link speedOf}: undefined for the normal speed. */
    speed: number | undefined;
    overrides: readonly PronunciationOverride[];
  }): Promise<{ key: string; result: TtsResult; synthesized: boolean }> {
    // Only the pronunciations that occur in the chunk: changing another word re-renders nothing.
    const matched = matchingPronunciations({
      text: chunk,
      pronunciations: [...(engine.pronunciations ?? []), ...overrides],
    });
    const key = ttsClipKey({
      engineId: await soundOf(engine),
      voice: voice ?? "",
      locale,
      normalizedText:
        matched.length > 0 ? `${chunk}\n${JSON.stringify(matched)}` : chunk,
      speed,
    });
    const useClips =
      clips !== undefined && (await clips.ready().catch(() => false));
    if (useClips) {
      const hit = await clips.get({ key }).catch(() => {});
      if (hit) return { key, result: hit, synthesized: false };
    }
    let synthesized = false;
    const compute = async (): Promise<TtsResult> => {
      synthesized = true;
      return assertFormat({
        engine,
        result: await engine.synthesize({
          text: chunk,
          locale,
          voice,
          ...(speed === undefined ? {} : { speed }),
          ...(matched.length > 0 ? { pronunciations: matched } : {}),
        }),
      });
    };
    if (useClips) {
      let pending = inflight.get(key);
      if (!pending) {
        pending = compute().then(async (result) => {
          await clips
            .put({ key, result, engineId: engine.id, voice: voice ?? "" })
            .catch(() => {});
          return result;
        });
        inflight.set(key, pending);
        void pending.then(
          () => inflight.delete(key),
          () => inflight.delete(key),
        );
      }
      const result = await pending;
      return { key, result, synthesized };
    }
    const stored = await cache.wrap<CachedAudio>({
      key,
      loader: async () => toCached({ result: await compute() }),
      ttlMs: CACHE_TTL_MS,
    });
    return { key, result: fromCached({ stored }), synthesized };
  }

  async function* chunked({
    engine,
    args,
  }: {
    engine: TtsEngine;
    args: SynthesizeArgs;
  }): AsyncGenerator<TtsResult, void, undefined> {
    const voice = args.voice ?? (await voiceOf({ engine }));
    assertVoice({ engine, voice });
    const speed = await speedOf({ engine, voice, locale: args.locale, requested: args.speed });
    const overrides = await pronunciations();
    const chunks = chunkText({
      text: normalizeSpokenText({
        text: args.text,
        locale: args.locale,
        keep: overrides.map((entry) => entry.word),
      }),
    });
    const start = (index: number) => {
      const promise = chunkAudio({
        engine,
        chunk: chunks[index]!,
        locale: args.locale,
        voice,
        speed,
        overrides,
      });
      promise.catch(() => {});
      return promise;
    };
    let next: Promise<{ result: TtsResult }> | undefined =
      chunks.length > 0 ? start(0) : undefined;
    for (let index = 0; index < chunks.length; index++) {
      const current = next!;
      // The next chunk is computed while this one is played.
      next = index + 1 < chunks.length ? start(index + 1) : undefined;
      let result: TtsResult;
      try {
        ({ result } = await current);
      } catch (error) {
        throw new SynthesisFailed(chunks.slice(index).join(" "), error);
      }
      yield result;
    }
  }

  async function* stream({
    engine,
    args,
  }: {
    engine: TtsEngine;
    args: SynthesizeArgs;
  }): AsyncGenerator<TtsResult, void, undefined> {
    if (engine.chunked) {
      yield* chunked({ engine, args });
      return;
    }
    assertVoice({ engine, voice: args.voice });
    // A whole prompt at once, stored like the chunks of a model engine.
    const overrides = await pronunciations();
    const { result } = await chunkAudio({
      engine,
      chunk: normalizeSpokenText({
        text: args.text,
        locale: args.locale,
        keep: overrides.map((entry) => entry.word),
      }),
      locale: args.locale,
      voice: args.voice,
      speed: await speedOf({
        engine,
        voice: args.voice,
        locale: args.locale,
        requested: args.speed,
      }),
      overrides,
    });
    yield result;
  }

  /**
   * Speak with the available engines in order until one succeeds. A fallback
   * engine gets the text the failed one has not spoken yet.
   */
  async function* speak({
    args,
  }: {
    args: SynthesizeArgs;
  }): AsyncGenerator<TtsResult, void, undefined> {
    let text = args.text;
    let failure: unknown;
    let unavailable: string | undefined;
    const list = await ranked({ locale: args.locale });
    for (const engine of list) {
      try {
        const check = await engine.checkAvailable();
        if (!check.available) {
          unavailable ??= check.reason;
          continue;
        }
        // A voice belongs to one engine: a fallback uses its own.
        const voice =
          failure === undefined ||
          engine.voices?.some((declared) => declared.id === args.voice)
            ? args.voice
            : undefined;
        yield* stream({ engine, args: { ...args, text, voice } });
        return;
      } catch (error) {
        if (error instanceof SynthesisFailed) text = error.remaining;
        failure ??= error instanceof SynthesisFailed ? error.cause : error;
        log?.(
          `The speech engine "${engine.id}" failed, trying the next one: ${extractErrorMessage(error)}`,
        );
      }
    }
    if (failure !== undefined) throw failure;
    throw new Error(unavailable ?? NO_ENGINE_REASON);
  }

  const collect = async (
    pieces: AsyncIterable<TtsResult>,
  ): Promise<TtsResult> => {
    const all: TtsResult[] = [];
    for await (const piece of pieces) all.push(piece);
    return all.length === 1 ? all[0]! : concatResults({ pieces: all });
  };

  async function whole({
    engine,
    args,
  }: {
    engine: TtsEngine;
    args: SynthesizeArgs;
  }): Promise<TtsResult> {
    return collect(stream({ engine, args }));
  }

  return {
    async speaks({ locale }) {
      const chosen = await pick({ locale });
      return (
        chosen.engine !== undefined &&
        supportsLocale({ declared: chosen.engine.locales, locale })
      );
    },

    async status() {
      const chosen = await pick();
      return chosen.engine
        ? { available: true, engineId: chosen.engine.id }
        : {
            available: false,
            engineId: chosen.engineId,
            reason: chosen.reason,
          };
    },
    synthesize: (args) => collect(speak({ args })),
    synthesizeStream: (args) => speak({ args }),
    engineIdOfEntry: ({ entryId }) =>
      engines().find((candidate) => candidate.libraryEntryId === entryId)?.id,
    async synthesizeWith({ entryId, ...args }) {
      const engine = engines().find(
        (candidate) => candidate.libraryEntryId === entryId,
      );
      if (!engine)
        throw new Error(
          `No text-to-speech engine is registered for "${entryId}".`,
        );
      const check = await engine.checkAvailable();
      if (!check.available) throw new Error(check.reason);
      return whole({ engine, args });
    },
    async prerender({ owner, texts }) {
      if (clips === undefined || !(await clips.ready().catch(() => false))) {
        return { chunks: 0, synthesized: 0, skipped: true };
      }
      const overrides = await pronunciations();
      const keys = new Set<string>();
      let synthesized = 0;
      let skipped = false;
      const engineOf = new Map<string, TtsEngine | undefined>();
      // Fixed pieces per (locale, piece): one shared by several prompts is rendered once.
      const fixed = new Map<
        string,
        { locale: string; chunk: string; engine: TtsEngine }
      >();
      for (const { text, locale } of texts) {
        if (!engineOf.has(locale)) {
          const chosen = await pick({ locale });
          // A language no voice speaks is not prepared: the engine that stands in may refuse it.
          engineOf.set(
            locale,
            chosen.engine &&
              supportsLocale({ declared: chosen.engine.locales, locale })
              ? chosen.engine
              : undefined,
          );
        }
        const engine = engineOf.get(locale);
        // No engine ready yet (none installed, or still installing): nothing to
        // prepare. Not a failure: installing an engine or choosing a voice
        // queues a fresh render once this pod has reconciled, so retrying here
        // would only leave failed jobs behind.
        if (!engine) {
          skipped = true;
          continue;
        }
        const spoken = normalizeSpokenText({
          text,
          locale,
          keep: overrides.map((entry) => entry.word),
        });
        for (const chunk of engine.chunked
          ? chunkText({ text: spoken })
          : [spoken]) {
          if (!hasPlaceholder({ text: chunk }))
            fixed.set(`${locale}\u0000${chunk}`, { locale, chunk, engine });
        }
      }
      for (const { locale, chunk, engine } of fixed.values()) {
        const voice = engine.chunked
          ? await voiceOf({ engine })
          : undefined;
        const clip = await chunkAudio({
          engine,
          chunk,
          locale,
          voice,
          speed: await speedOf({ engine, voice, locale, requested: undefined }),
          overrides,
        });
        keys.add(clip.key);
        if (clip.synthesized) synthesized += 1;
      }
      if (!skipped || keys.size > 0)
        await clips.pin({ owner, keys: [...keys] });
      return {
        chunks: keys.size,
        synthesized,
        skipped: skipped && keys.size === 0,
      };
    },
  };
}
