import {
  DEFAULT_AUDIO_FORMAT,
  supportsLocale,
  type SpeechToTextEngine,
  type SpeechStream,
  type SpeechTranscriber,
  type SpeechTranscript,
  type TranscriberStream,
  type AudioFormat,
  type TranscribeRequest,
} from "@checkstack/voice-backend-api";
import { extractErrorMessage } from "@checkstack/common";

export type SpeechStatus =
  | { available: true; engineId: string }
  | { available: false; engineId: string | null; reason: string };

export const NO_SPEECH_ENGINE_REASON =
  "No speech recognition engine is registered.";

const languageOf = ({ locale }: { locale: string }) =>
  new Intl.DisplayNames(["en"], { type: "language" }).of(locale) ?? locale;

/** Why no engine can be used for a language that none of them understands. */
export const noModelForLanguageReason = ({ locale }: { locale: string }) =>
  `No installed speech recognition model understands ${languageOf({ locale })}. Install one that does under Voices in the voice call settings.`;

/** Transcriptions running at once on this pod: each one is CPU-heavy. */
export const MAX_CONCURRENT_TRANSCRIPTIONS = 2;
/** Transcriptions allowed to wait; beyond this an answer is "not heard" at once. */
export const MAX_QUEUED_TRANSCRIPTIONS = 6;
/**
 * Longest one transcription may take before the answer counts as not heard,
 * when the step sets none (`transcribeSeconds`). Also the hard ceiling.
 */
export const TRANSCRIBE_TIMEOUT_MS = 10_000;
/** No step may ask for more than this (the compiled flow bounds it too). */
export const TRANSCRIBE_TIMEOUT_CEILING_MS = 30_000;
/** Live recognitions open at once on this pod; beyond it an answer is recorded first. */
export const MAX_CONCURRENT_STREAMS = 8;
/** A live recognition that is never finished is thrown away after this long. */
export const MAX_STREAM_MS = 90_000;

/**
 * A counting gate: at most `limit` tasks run, at most `queue` wait, and a task
 * beyond that is refused immediately (never an unbounded backlog on a pod that
 * is already busy). Pod-local by design: it bounds THIS process's CPU.
 */
export function createGate({ limit, queue }: { limit: number; queue: number }) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return {
    get active() {
      return active;
    },
    get waiting() {
      return waiting.length;
    },
    async run<T>(
      task: () => Promise<T>,
    ): Promise<{ ran: true; value: T } | { ran: false }> {
      if (active >= limit) {
        if (waiting.length >= queue) return { ran: false };
        await new Promise<void>((resolve) => waiting.push(resolve));
      } else {
        active += 1;
      }
      try {
        return { ran: true, value: await task() };
      } finally {
        const next = waiting.shift();
        if (next) next();
        else active -= 1;
      }
    },
  };
}

/**
 * Speech to text over the registered engines. The highest-precedence AVAILABLE
 * engine transcribes. Every failure (no engine, a busy pod, a timeout, an
 * engine error) answers `undefined`: the answer is simply not heard and the
 * step's keys and timeout apply. It never throws, so a missing binary or model
 * can never crash or hang a call.
 */
export function createSpeechService({
  engines,
  preferred = async () => {},
  warn = () => {},
  maxConcurrent = MAX_CONCURRENT_TRANSCRIPTIONS,
  maxQueued = MAX_QUEUED_TRANSCRIPTIONS,
  timeoutMs = TRANSCRIBE_TIMEOUT_MS,
  maxStreams = MAX_CONCURRENT_STREAMS,
}: {
  engines: () => readonly SpeechToTextEngine[];
  /** The library ENTRY id the administrator chose for a locale (library default); its engine is tried first. */
  preferred?: (args: { locale: string }) => Promise<string | undefined>;
  warn?: (message: string) => void;
  maxConcurrent?: number;
  maxQueued?: number;
  timeoutMs?: number;
  maxStreams?: number;
}): SpeechTranscriber &
  Required<Pick<SpeechTranscriber, "openStream" | "prepare">> & {
  status(args?: { locale?: string }): Promise<SpeechStatus>;
} {
  const gate = createGate({ limit: maxConcurrent, queue: maxQueued });
  let streams = 0;
  /**
   * The engines that understand the language, in the order they are tried: the
   * chosen entry's engine before the rest. An engine that does not understand
   * it is never asked: it would transcribe nonsense.
   */
  const ranked = async ({ locale }: { locale?: string }) => {
    const byPriority = engines().toSorted(
      (a, b) => (b.precedence ?? 0) - (a.precedence ?? 0),
    );
    // Without a language: every engine, whatever it understands.
    if (locale === undefined) return byPriority;
    const flags = await Promise.all(
      byPriority.map(async (engine) =>
        engine.understands
          ? engine.understands({ locale })
          : supportsLocale({ declared: engine.locales, locale }),
      ),
    );
    const understanding = byPriority.filter((_engine, index) => flags[index]);
    const chosen = await preferred({ locale }).catch(() => {});
    const first =
      chosen === undefined
        ? undefined
        : understanding.find((engine) => engine.libraryEntryId === chosen);
    return first
      ? [first, ...understanding.filter((engine) => engine !== first)]
      : understanding;
  };

  async function pick({ locale }: { locale?: string } = {}): Promise<
    | { engine: SpeechToTextEngine }
    | { engine: undefined; reason: string; engineId: string | null }
  > {
    const list = await ranked({ locale });
    if (list.length === 0) {
      return {
        engine: undefined,
        reason:
          engines().length === 0 || locale === undefined
            ? NO_SPEECH_ENGINE_REASON
            : noModelForLanguageReason({ locale }),
        engineId: null,
      };
    }
    let first: { id: string; reason: string } | undefined;
    for (const engine of list) {
      const check = await engine.checkAvailable().catch((error: unknown) => ({
        available: false as const,
        reason: extractErrorMessage(error),
      }));
      if (check.available) return { engine };
      first ??= { id: engine.id, reason: check.reason };
    }
    return { engine: undefined, reason: first!.reason, engineId: first!.id };
  }

  const limitOf = (requested: number | undefined) =>
    Math.min(requested ?? timeoutMs, TRANSCRIBE_TIMEOUT_CEILING_MS);

  /** `work`, or a rejection once `signal` aborts. */
  const bounded = <T>(work: Promise<T>, signal: AbortSignal): Promise<T> =>
    Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        const fail = () => reject(new Error("transcription timed out"));
        if (signal.aborted) fail();
        else signal.addEventListener("abort", fail, { once: true });
      }),
    ]);

  async function transcribe({
    audio,
    format,
    locale,
    hints,
    timeoutMs: requestedMs,
  }: TranscribeRequest & {
    timeoutMs?: number;
  }): Promise<SpeechTranscript | undefined> {
    const chosen = await pick({ locale });
    if (!chosen.engine) return;
    const { engine } = chosen;
    if (!accepts({ engine, format })) {
      warn(
        `The engine "${engine.id}" does not accept "${format}" audio; an answer was not transcribed.`,
      );
      return;
    }
    try {
      const outcome = await gate.run(async () => {
        const signal = AbortSignal.timeout(limitOf(requestedMs));
        return bounded(
          engine.transcribe({ audio, format, locale, hints, signal }),
          signal,
        );
      });
      if (!outcome.ran) {
        warn("Speech recognition is busy; an answer was not transcribed.");
        return;
      }
      return outcome.value;
    } catch (error) {
      warn(`Speech recognition failed: ${extractErrorMessage(error)}`);
      return;
    }
  }

  const accepts = ({
    engine,
    format,
  }: {
    engine: SpeechToTextEngine;
    format: AudioFormat;
  }) => (engine.inputFormats ?? [DEFAULT_AUDIO_FORMAT]).includes(format);

  /**
   * One live recognition. It ALWAYS keeps the audio: when the engine cannot
   * stream, the pod has no room, or the stream fails at any point, `finish`
   * transcribes the whole recording instead.
   */
  function openStream({
    format,
    locale,
    hints,
    onPartial,
    onEndOfTurn,
  }: Parameters<
    NonNullable<SpeechTranscriber["openStream"]>
  >[0]): TranscriberStream {
    const recorded: Uint8Array[] = [];
    const controller = new AbortController();
    let live: SpeechStream | undefined;
    let failed = false;
    let closed = false;
    let holding = false;
    const release = () => {
      if (!holding) return;
      holding = false;
      streams -= 1;
    };
    const drop = () => {
      failed = true;
      controller.abort();
      try {
        live?.abort();
      } catch (error) {
        warn(`Speech recognition failed: ${extractErrorMessage(error)}`);
      }
      live = undefined;
      release();
    };
    const feed = (audio: Uint8Array) => {
      try {
        live?.push({ audio });
      } catch (error) {
        warn(`Live speech recognition failed: ${extractErrorMessage(error)}`);
        drop();
      }
    };
    const expire = setTimeout(() => {
      closed = true;
      drop();
    }, MAX_STREAM_MS);
    expire.unref?.();

    const opening = (async () => {
      const chosen = await pick({ locale });
      const engine = chosen.engine;
      if (!engine?.openStream || !accepts({ engine, format })) return;
      if (closed || failed || streams >= maxStreams) return;
      streams += 1;
      holding = true;
      // Whatever arrived while the engine was chosen and opened goes first.
      const opened = await engine.openStream({
        format,
        locale,
        hints,
        onPartial,
        onEndOfTurn,
        signal: controller.signal,
      });
      if (closed || failed) {
        opened.abort();
        release();
        return;
      }
      live = opened;
      for (const audio of recorded) feed(audio);
    })().catch((error: unknown) => {
      warn(`Live speech recognition failed: ${extractErrorMessage(error)}`);
      drop();
    });

    const end = () => {
      closed = true;
      clearTimeout(expire);
    };
    return {
      push({ audio }) {
        if (closed) return;
        // A copy: the caller may reuse its buffer.
        const kept = new Uint8Array(audio);
        recorded.push(kept);
        feed(kept);
      },
      async finish({ timeoutMs: requestedMs }: { timeoutMs?: number } = {}) {
        if (closed) return;
        const signal = AbortSignal.timeout(limitOf(requestedMs));
        const stream = await bounded(opening, signal).then(
          () => live,
          () => {},
        );
        end();
        if (stream && !failed) {
          try {
            const transcript = await bounded(stream.finish(), signal);
            release();
            return transcript;
          } catch (error) {
            warn(
              `Live speech recognition failed: ${extractErrorMessage(error)}`,
            );
          }
        }
        drop();
        const audio = new Uint8Array(
          recorded.reduce((sum, piece) => sum + piece.length, 0),
        );
        let offset = 0;
        for (const piece of recorded) {
          audio.set(piece, offset);
          offset += piece.length;
        }
        return transcribe({
          audio,
          format,
          locale,
          hints,
          timeoutMs: requestedMs,
        });
      },
      abort() {
        if (closed) return;
        end();
        drop();
      },
    };
  }

  return {
    async status(args) {
      const chosen = await pick(args);
      return chosen.engine
        ? { available: true, engineId: chosen.engine.id }
        : {
            available: false,
            engineId: chosen.engineId,
            reason: chosen.reason,
          };
    },
    async available(args) {
      const chosen = await pick(args);
      return chosen.engine !== undefined;
    },
    async prepare({ locale }) {
      const chosen = await pick({ locale });
      await chosen.engine?.prepare?.({ locale }).catch((error: unknown) => {
        warn(`Speech recognition is not ready: ${extractErrorMessage(error)}`);
      });
    },
    transcribe,
    openStream,
  };
}
