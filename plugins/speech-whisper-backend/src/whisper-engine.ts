import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  bytesToPcm16,
  effectiveCpuCount,
  pcm16ToBytes,
  resamplePcm16,
  type SpeechToTextEngine,
  type SpeechTranscript,
  type TranscriptSegment,
} from "@checkstack/voice-backend-api";
import { qualifyId } from "@checkstack/common";
import { z } from "zod";
import { WHISPER_ENTRY_ID } from "./entries";
import { SPEECH_MODELS } from "./speech-model";
import { pluginMetadata } from "./plugin-metadata";

/** What the engine needs from the OS: a test seam, Bun's in production. */
export interface WhisperRuntime {
  /** Absolute path of the `whisper-cli` binary, or undefined when it is not installed. */
  locate(): string | undefined;
  run(args: {
    command: string;
    args: string[];
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<{ stdout: string; stderr: string; exitCode: number }>;
}

export const WHISPER_MISSING_REASON =
  "whisper-cli (whisper.cpp) was not found. The Checkstack image includes it; elsewhere build whisper.cpp and set WHISPER_CLI_PATH to the whisper-cli binary.";

export const WHISPER_MODEL_MISSING_REASON =
  "The speech recognition model is not installed on this server. An administrator can install it under Voices in the voice call settings.";

export const bunWhisperRuntime: WhisperRuntime = {
  locate: () =>
    process.env.WHISPER_CLI_PATH || Bun.which("whisper-cli") || undefined,
  run: async ({ command, args, timeoutMs, signal }) => {
    const proc = Bun.spawn([command, ...args], {
      stdout: "pipe",
      stderr: "pipe",
      timeout: timeoutMs,
      signal,
      killSignal: "SIGKILL",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { stdout, stderr, exitCode };
  },
};

const TIMEOUT_MS = 30_000;
const WHISPER_RATE = 16_000;
/** Longer than any answer a `listen` step records (max 30 s) plus slack. */
const MAX_AUDIO_SECONDS = 45;
const LOCALE_PATTERN = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;
const MAX_PROMPT_CHARS = 200;

/** A 16 kHz mono 16-bit WAV file of 8 kHz telephony PCM. */
export function wavForWhisper({ pcm8k }: { pcm8k: Uint8Array }): Uint8Array {
  const upsampled = resamplePcm16({
    pcm: { samples: bytesToPcm16({ bytes: pcm8k }), sampleRate: 8000 },
    targetRate: WHISPER_RATE,
  });
  const data = pcm16ToBytes({ samples: upsampled.samples });
  const out = new Uint8Array(44 + data.length);
  const view = new DataView(out.buffer);
  const tag = (offset: number, text: string) => {
    for (const [index, char] of [...text].entries())
      out[offset + index] = char.codePointAt(0) ?? 0;
  };
  tag(0, "RIFF");
  view.setUint32(4, 36 + data.length, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, WHISPER_RATE, true);
  view.setUint32(28, WHISPER_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, data.length, true);
  out.set(data, 44);
  return out;
}

/** The initial prompt that biases recognition toward the step's phrases. */
export function promptFromHints({
  hints,
}: {
  hints: readonly string[] | undefined;
}): string | undefined {
  if (!hints || hints.length === 0) return undefined;
  const unique = [
    ...new Set(
      hints.map((hint) =>
        hint
          .replaceAll(/[^\p{L}\p{N}' ]/gu, " ")
          .replaceAll(/\s+/g, " ")
          .trim(),
      ),
    ),
  ].filter((hint) => hint !== "");
  const joined = unique.join(", ").slice(0, MAX_PROMPT_CHARS);
  return joined === "" ? undefined : joined;
}

const JsonSchema = z.object({
  transcription: z.array(
    z.object({
      text: z.string(),
      offsets: z.object({ from: z.number(), to: z.number() }).optional(),
      tokens: z
        .array(
          z.object({
            text: z.string(),
            id: z.number().optional(),
            p: z.number().optional(),
          }),
        )
        .optional(),
    }),
  ),
});

/** Whisper writes these for silence or noise; they are not words. */
const NON_SPEECH = /^\s*[[(][^\])]*[\])]\s*$/;

/**
 * The text and mean token probability of whisper.cpp's `--output-json-full`.
 * Special tokens (`[_BEG_]`, `<|endoftext|>`) are not counted; a transcript
 * that is only a bracketed marker ("[BLANK_AUDIO]", "(silence)") is empty.
 */
export function parseWhisperJson({ json }: { json: string }): {
  text: string;
  confidence: number;
  segments?: TranscriptSegment[];
} {
  const parsed = JsonSchema.parse(JSON.parse(json));
  const text = parsed.transcription
    .map((segment) => segment.text)
    .join(" ")
    .replaceAll(/\s+/g, " ")
    .trim();
  if (text === "" || NON_SPEECH.test(text)) return { text: "", confidence: 0 };
  const probabilities = parsed.transcription
    .flatMap((segment) => segment.tokens ?? [])
    .filter(
      (token) =>
        !token.text.startsWith("[_") &&
        !token.text.startsWith("<|") &&
        token.p !== undefined,
    )
    .map((token) => token.p as number);
  if (probabilities.length === 0)
    return {
      text,
      confidence: 0.5,
      segments: segmentsOf({ transcription: parsed.transcription }),
    };
  const mean =
    probabilities.reduce((sum, p) => sum + p, 0) / probabilities.length;
  return {
    text,
    confidence: Math.min(1, Math.max(0, mean)),
    segments: segmentsOf({ transcription: parsed.transcription }),
  };
}

function segmentsOf({
  transcription,
}: {
  transcription: z.infer<typeof JsonSchema>["transcription"];
}): TranscriptSegment[] | undefined {
  const segments = transcription
    .map((segment): TranscriptSegment => ({
      text: segment.text.replaceAll(/\s+/g, " ").trim(),
      ...(segment.offsets === undefined
        ? {}
        : { startMs: segment.offsets.from, endMs: segment.offsets.to }),
    }))
    .filter((segment) => segment.text !== "");
  return segments.length === 0 ? undefined : segments;
}

export interface WhisperEngineOptions {
  runtime?: WhisperRuntime;
  /**
   * The installed files of the entry (`registration.localFiles()`), or
   * undefined while it is not installed on this pod (the engine is then
   * unavailable). The entry holds exactly ONE model file: its path is used.
   */
  files: () => Promise<Record<string, string> | undefined>;
  threads?: number;
}

/**
 * Speech to text over whisper.cpp's `whisper-cli`, run as a subprocess (no
 * shell: an argument array) with a timeout. The audio travels through a private
 * temp directory that is always removed. Whether it understands another
 * language than English depends on the installed model.
 */
export function createWhisperEngine({
  runtime = bunWhisperRuntime,
  files,
  // The container's CPU quota, not the host's cores (`navigator.hardwareConcurrency`
  // ignores cgroup limits): more threads than quota only throttles the process.
  threads = Math.max(1, Math.min(4, effectiveCpuCount())),
}: WhisperEngineOptions): SpeechToTextEngine {
  const model = async (): Promise<
    { path: string; multilingual: boolean } | undefined
  > => {
    const installed = await files();
    const first =
      installed === undefined ? undefined : Object.entries(installed)[0];
    if (first === undefined) return undefined;
    const [id, modelPath] = first;
    return {
      path: modelPath,
      multilingual:
        SPEECH_MODELS.find((candidate) => candidate.id === id)?.multilingual ??
        false,
    };
  };
  const languageOf = ({ locale }: { locale: string }) =>
    locale.toLowerCase().split("-")[0]!;
  return {
    // The name has a dot, so it is written with the plugin id.
    id: qualifyId({ pluginId: pluginMetadata.pluginId, localId: "whisper.cpp" }),
    label: "whisper.cpp",
    libraryEntryId: WHISPER_ENTRY_ID,
    locales: ["en", "de"],
    precedence: 0,
    async understands({ locale }) {
      if (languageOf({ locale }) === "en") return true;
      // Not installed on this server: the reason is reported by checkAvailable.
      const active = await model();
      return active === undefined || active.multilingual;
    },
    async checkAvailable() {
      if (!runtime.locate())
        return { available: false as const, reason: WHISPER_MISSING_REASON };
      if (!(await model())) {
        return {
          available: false as const,
          reason: WHISPER_MODEL_MISSING_REASON,
        };
      }
      return { available: true as const };
    },
    async transcribe({
      audio,
      format,
      locale,
      hints,
      signal,
    }): Promise<SpeechTranscript> {
      const command = runtime.locate();
      if (!command) throw new Error(WHISPER_MISSING_REASON);
      const active = await model();
      if (!active) throw new Error(WHISPER_MODEL_MISSING_REASON);
      if (format !== "pcm_s16le_8k")
        throw new Error(`Unsupported audio format "${format}"`);
      if (audio.byteLength > MAX_AUDIO_SECONDS * 8000 * 2)
        throw new Error("The recording is too long");
      const normalized = locale.toLowerCase();
      if (!LOCALE_PATTERN.test(normalized))
        throw new Error(`Invalid locale "${locale}"`);
      const language = languageOf({ locale: normalized });
      if (language !== "en" && !active.multilingual) {
        throw new Error(
          `The installed speech model understands English only, not "${locale}"`,
        );
      }
      const dir = await mkdtemp(path.join(tmpdir(), "checkstack-stt-"));
      try {
        const wavPath = path.join(dir, "answer.wav");
        const outputBase = path.join(dir, "result");
        await writeFile(wavPath, wavForWhisper({ pcm8k: audio }));
        const prompt = promptFromHints({ hints });
        const result = await runtime.run({
          command,
          args: [
            "-m",
            active.path,
            "-f",
            wavPath,
            "-l",
            language,
            "-t",
            String(threads),
            "-nt",
            "-np",
            "-ojf",
            "-of",
            outputBase,
            ...(prompt === undefined ? [] : ["--prompt", prompt]),
          ],
          timeoutMs: TIMEOUT_MS,
          signal,
        });
        if (result.exitCode !== 0) {
          throw new Error(
            `whisper-cli failed (exit ${result.exitCode}): ${result.stderr.trim().slice(-200)}`,
          );
        }
        const heard = parseWhisperJson({
          json: await readFile(`${outputBase}.json`, "utf8"),
        });
        return { ...heard, language };
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
