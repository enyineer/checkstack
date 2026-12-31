import {
  bytesToPcm16,
  createStreamingUpsampler,
  pcm16ToBytes,
  type SpeechStream,
  type SpeechToTextEngine,
  type SpeechTranscript,
  type SpeechStreamRequest,
} from "@checkstack/voice-backend-api";
import { extractErrorMessage, qualifyId } from "@checkstack/common";
import {
  TINYASR_ENTRY_ID,
  TINYASR_LIBRARY_PACKS,
  TINYASR_VAD_ARTIFACT_ID,
} from "./entries";
import { modelCodeFor } from "./languages";
import { TINYASR_PACKS } from "./pack-data";
import { createPackPool, type PackPool } from "./pack-process";
import { pluginMetadata } from "./plugin-metadata";
import {
  createTranscriptState,
  parseEvents,
  parseWords,
  textOfWords,
  type Word,
} from "./protocol";

export const TINYASR_MISSING_REASON =
  "checkstack-tinyasr was not found. The Checkstack image includes it; elsewhere build it from plugins/speech-tinyasr-backend/native and set TINYASR_PATH to the binary.";

export const TINYASR_PACK_MISSING_REASON =
  "No language pack for speech recognition is installed on this server. An administrator can install one under Voices in the voice call settings.";

export const locateTinyasr = (): string | undefined =>
  process.env.TINYASR_PATH || Bun.which("checkstack-tinyasr") || undefined;

const PHONE_RATE = 8000;
const MODEL_RATE = 16_000;
/** Longer than any answer a `listen` step records, plus slack. */
const MAX_AUDIO_SECONDS = 90;
const MAX_HINT_CHARS = 600;
/** The models give no probability for an answer. */
export const TINYASR_CONFIDENCE = 0.8;

/** The step's phrases as the comma separated list the models are biased with. */
export function hintList({
  hints,
}: {
  hints: readonly string[] | undefined;
}): string {
  const unique = [
    ...new Set(
      (hints ?? []).map((hint) =>
        hint
          .replaceAll(/[^\p{L}\p{M}\p{N}' -]/gu, " ")
          .replaceAll(/\s+/g, " ")
          .trim(),
      ),
    ),
  ].filter((hint) => hint !== "");
  let out = "";
  for (const hint of unique) {
    const next = out === "" ? hint : `${out}, ${hint}`;
    if (next.length > MAX_HINT_CHARS) break;
    out = next;
  }
  return out;
}

const transcriptOf = ({
  words,
  language,
}: {
  words: readonly Word[];
  language: string;
}): SpeechTranscript => {
  const text = textOfWords({ words });
  return {
    text,
    confidence: text === "" ? 0 : TINYASR_CONFIDENCE,
    language,
  };
};

export interface TinyasrEngineOptions {
  /** The installed files of the entry (`registration.localFiles()`). */
  files: () => Promise<Record<string, string> | undefined>;
  locate?: () => string | undefined;
  pool?: PackPool;
}

interface Chosen {
  modelPath: string;
  vadPath: string;
  code: string;
}

/**
 * Speech to text over `checkstack-tinyasr`, one warm process per language pack.
 * It listens while the caller speaks (`openStream`) and reads whole recordings
 * (`transcribe`). Which languages it understands is what the installed packs
 * speak.
 */
export function createTinyasrEngine({
  files,
  locate = locateTinyasr,
  pool = createPackPool({ command: locate }),
}: TinyasrEngineOptions): SpeechToTextEngine &
  Required<Pick<SpeechToTextEngine, "openStream" | "prepare">> {
  /** The installed pack to use for a language: the preferred one, else the first that has it. */
  const choose = async ({
    locale,
  }: {
    locale: string;
  }): Promise<Chosen | undefined> => {
    const installed = await files();
    const vadPath = installed?.[TINYASR_VAD_ARTIFACT_ID];
    if (!installed || !vadPath) return;
    const language = locale.toLowerCase().split(/[-_]/)[0]!;
    const candidates = TINYASR_LIBRARY_PACKS.filter(
      (pack) => installed[pack.id],
    ).toSorted(
      (a, b) =>
        Number(b.preferredFor.includes(language)) -
        Number(a.preferredFor.includes(language)),
    );
    for (const pack of candidates) {
      const code = modelCodeFor({
        locale,
        codes: TINYASR_PACKS.find((data) => data.id === pack.id)!.codes,
      });
      if (code) return { modelPath: installed[pack.id]!, vadPath, code };
    }
    return;
  };

  const chooseOrThrow = async ({ locale }: { locale: string }) => {
    const chosen = await choose({ locale });
    if (!chosen) throw new Error(TINYASR_PACK_MISSING_REASON);
    return chosen;
  };

  /** A session of a loaded pack that takes 8 kHz phone audio. */
  const open = async ({
    live,
    locale,
    hints,
    format,
    signal,
    onEvents,
  }: {
    live: boolean;
    locale: string;
    hints: readonly string[] | undefined;
    format: string;
    signal: AbortSignal | undefined;
    onEvents?: (args: { json: string }) => void;
  }) => {
    if (format !== "pcm_s16le_8k") {
      throw new Error(`Unsupported audio format "${format}"`);
    }
    const chosen = await chooseOrThrow({ locale });
    const process = pool.get(chosen);
    await process.ready;
    signal?.throwIfAborted();
    const session = process.open({
      live,
      language: chosen.code,
      hints: hintList({ hints }),
      onEvents,
    });
    signal?.addEventListener("abort", () => session.abort(), { once: true });
    const upsampler = createStreamingUpsampler({
      sourceRate: PHONE_RATE,
      targetRate: MODEL_RATE,
    });
    let bytes = 0;
    /** An odd byte left over from the last piece. */
    let odd: number | undefined;
    const send = (samples: Int16Array) => {
      if (samples.length > 0) {
        session.audio({ pcm16k: pcm16ToBytes({ samples }) });
      }
    };
    return {
      language: chosen.code,
      push({ audio }: { audio: Uint8Array }) {
        bytes += audio.length;
        if (bytes > MAX_AUDIO_SECONDS * PHONE_RATE * 2) {
          throw new Error("The recording is too long");
        }
        let whole = audio;
        if (odd !== undefined) {
          whole = new Uint8Array(audio.length + 1);
          whole[0] = odd;
          whole.set(audio, 1);
        }
        odd = whole.length % 2 === 1 ? whole.at(-1) : undefined;
        const samples = bytesToPcm16({
          bytes: whole.subarray(0, whole.length - (whole.length % 2)),
        });
        send(upsampler.push({ samples }));
      },
      finish() {
        send(upsampler.flush());
        return session.finish();
      },
      abort: () => session.abort(),
    };
  };

  return {
    id: qualifyId({ pluginId: pluginMetadata.pluginId, localId: "tinyasr" }),
    label: "TinyASR",
    libraryEntryId: TINYASR_ENTRY_ID,
    // Before every other engine where a pack speaks the language; an engine an
    // administrator chose for a language still comes first.
    precedence: 100,
    async understands({ locale }) {
      const installed = await files();
      // Nothing installed here: offered for every language it can learn, so
      // `checkAvailable` says what to do.
      if (!installed) {
        const language = locale.toLowerCase().split(/[-_]/)[0]!;
        return TINYASR_LIBRARY_PACKS.some((pack) =>
          pack.languages.includes(language),
        );
      }
      return (await choose({ locale })) !== undefined;
    },
    async checkAvailable() {
      if (!locate()) {
        return { available: false as const, reason: TINYASR_MISSING_REASON };
      }
      const installed = await files();
      if (!installed?.[TINYASR_VAD_ARTIFACT_ID]) {
        return {
          available: false as const,
          reason: TINYASR_PACK_MISSING_REASON,
        };
      }
      return { available: true as const };
    },
    async prepare({ locale }) {
      const chosen = await choose({ locale });
      if (chosen) await pool.get(chosen).ready;
    },
    async transcribe({ audio, format, locale, hints, signal }) {
      const session = await open({
        live: false,
        locale,
        hints,
        format,
        signal,
      });
      session.push({ audio });
      const json = await session.finish();
      return transcriptOf({
        words: parseWords({ json }),
        language: session.language,
      });
    },
    async openStream({
      format,
      locale,
      hints,
      signal,
      onPartial,
      onEndOfTurn,
    }: SpeechStreamRequest): Promise<SpeechStream> {
      const state = createTranscriptState();
      const apply = ({ json }: { json: string }) => {
        const { partial, endOfTurnMs } = state.apply({
          events: parseEvents({ json }),
        });
        if (partial !== undefined) onPartial?.({ text: partial });
        if (endOfTurnMs !== undefined) onEndOfTurn?.({ atMs: endOfTurnMs });
      };
      let broken: Error | undefined;
      const session = await open({
        live: true,
        locale,
        hints,
        format,
        signal,
        onEvents: (args) => {
          try {
            apply(args);
          } catch (error) {
            broken = new Error(extractErrorMessage(error));
          }
        },
      });
      return {
        push: (args) => session.push(args),
        async finish() {
          apply({ json: await session.finish() });
          if (broken) throw broken;
          return transcriptOf({
            words: state.words(),
            language: session.language,
          });
        },
        abort: () => session.abort(),
      };
    },
  };
}
