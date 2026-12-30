import {
  DEFAULT_AUDIO_FORMAT,
  supportsLocale,
  type SpeechToTextEngine,
  type SpeechTranscriber,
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
}: {
  engines: () => readonly SpeechToTextEngine[];
  /** The library ENTRY id the administrator chose for a locale (library default); its engine is tried first. */
  preferred?: (args: { locale: string }) => Promise<string | undefined>;
  warn?: (message: string) => void;
  maxConcurrent?: number;
  maxQueued?: number;
  timeoutMs?: number;
}): SpeechTranscriber & {
  status(args?: { locale?: string }): Promise<SpeechStatus>;
} {
  const gate = createGate({ limit: maxConcurrent, queue: maxQueued });
  /**
   * The engines that understand the language, in the order they are tried: the
   * chosen entry's engine before the rest. An engine that does not understand
   * it is never asked: it would transcribe nonsense.
   */
  const ranked = async ({ locale }: { locale: string }) => {
    const byPriority = engines().toSorted(
      (a, b) => (b.precedence ?? 0) - (a.precedence ?? 0),
    );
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

  async function pick({ locale = "en" }: { locale?: string } = {}): Promise<
    | { engine: SpeechToTextEngine }
    | { engine: undefined; reason: string; engineId: string | null }
  > {
    const list = await ranked({ locale });
    if (list.length === 0) {
      return {
        engine: undefined,
        reason:
          engines().length === 0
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
    async available() {
      const chosen = await pick();
      return chosen.engine !== undefined;
    },
    async transcribe({ audio, format, locale, hints, timeoutMs: requestedMs }) {
      const chosen = await pick({ locale });
      if (!chosen.engine) return;
      const { engine } = chosen;
      if (!(engine.inputFormats ?? [DEFAULT_AUDIO_FORMAT]).includes(format)) {
        warn(
          `The engine "${engine.id}" does not accept "${format}" audio; an answer was not transcribed.`,
        );
        return;
      }
      try {
        const outcome = await gate.run(async () => {
          const signal = AbortSignal.timeout(
            Math.min(requestedMs ?? timeoutMs, TRANSCRIBE_TIMEOUT_CEILING_MS),
          );
          return Promise.race([
            engine.transcribe({ audio, format, locale, hints, signal }),
            new Promise<never>((_resolve, reject) => {
              signal.addEventListener(
                "abort",
                () => reject(new Error("transcription timed out")),
                {
                  once: true,
                },
              );
            }),
          ]);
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
    },
  };
}
