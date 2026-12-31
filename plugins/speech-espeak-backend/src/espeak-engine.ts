import {
  parseWavPcm16,
  pcm16ToBytes,
  prepareSpeechText,
  resamplePcm16,
  type SpeechProgram,
  type SynthesizeArgs,
  type TtsEngine,
  type TtsResult,
} from "@checkstack/voice-backend-api";

/** What the engine needs from the OS: a test seam, Bun's in production. */
export interface EspeakRuntime {
  /**
   * Run a program. `env` is set for the installed library program (its own
   * library and data paths); it is undefined for a system binary, which runs
   * with the default environment.
   */
  run(args: {
    command: string;
    args: string[];
    env?: Record<string, string>;
    timeoutMs: number;
  }): Promise<{ stdout: Uint8Array; stderr: string; exitCode: number }>;
}

const TIMEOUT_MS = 15_000;
/** The words per minute of the normal speed (eSpeak's `-s`). */
const WORDS_PER_MINUTE = 150;
export const ESPEAK_MISSING_REASON =
  "eSpeak NG is not installed. An administrator can install it under Voices in the voice call settings.";

export const bunEspeakRuntime: EspeakRuntime = {
  run: async ({ command, args, env, timeoutMs }) => {
    const proc = Bun.spawn([command, ...args], {
      ...(env ? { env } : {}),
      stdout: "pipe",
      stderr: "pipe",
      timeout: timeoutMs,
      killSignal: "SIGKILL",
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).bytes(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { stdout, stderr, exitCode };
  },
};

/** A binary already on the server (`ESPEAK_NG_PATH` or the PATH), used when the library entry is not installed. */
export function systemEspeakBinary(): string | undefined {
  return process.env.ESPEAK_NG_PATH || Bun.which("espeak-ng") || undefined;
}

const LOCALE_PATTERN = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;
const VOICE_PATTERN = /^[\w+-]{1,40}$/;

/** The espeak-ng voice for a locale: `en` -> `en-us`, `de-AT` -> `de-at`. */
export function espeakVoiceFor({
  locale,
  voice,
}: {
  locale: string;
  voice?: string;
}): string {
  if (voice !== undefined) {
    if (!VOICE_PATTERN.test(voice))
      throw new Error(`Invalid voice name "${voice}"`);
    return voice;
  }
  const normalized = locale.toLowerCase();
  if (!LOCALE_PATTERN.test(normalized))
    throw new Error(`Invalid locale "${locale}"`);
  return normalized === "en" ? "en-us" : normalized;
}

interface ResolvedProgram {
  command: string;
  env?: Record<string, string>;
}

export function createEspeakEngine({
  program,
  systemBinary = systemEspeakBinary,
  runtime = bunEspeakRuntime,
}: {
  /** The installed library program on this server, or undefined while it is not installed. */
  program: () => Promise<SpeechProgram | undefined>;
  /** Fallback binary on the system, used when nothing is installed from the library. */
  systemBinary?: () => string | undefined;
  runtime?: EspeakRuntime;
}): TtsEngine {
  async function resolve(): Promise<ResolvedProgram | undefined> {
    const installed = await program();
    if (installed) return { command: installed.command, env: installed.env };
    const system = systemBinary();
    return system ? { command: system } : undefined;
  }
  return {
    id: "espeak-ng",
    label: "eSpeak NG",
    precedence: 0,
    libraryEntryId: "espeak-ng",
    speedRange: { min: 0.7, max: 1.3 },
    async checkAvailable() {
      return (await resolve())
        ? { available: true as const }
        : { available: false as const, reason: ESPEAK_MISSING_REASON };
    },
    async synthesize({
      text,
      locale,
      voice,
      speed = 1,
    }: SynthesizeArgs): Promise<TtsResult> {
      const resolved = await resolve();
      if (!resolved) throw new Error(ESPEAK_MISSING_REASON);
      const speech = prepareSpeechText({ text });
      // Argument array, no shell; `--` so text starting with "-" is text.
      const result = await runtime.run({
        command: resolved.command,
        args: [
          "-v",
          espeakVoiceFor({ locale, voice }),
          "-s",
          String(Math.round(WORDS_PER_MINUTE * speed)),
          "--stdout",
          "--",
          speech,
        ],
        ...(resolved.env ? { env: resolved.env } : {}),
        timeoutMs: TIMEOUT_MS,
      });
      if (result.exitCode !== 0 || result.stdout.byteLength === 0) {
        throw new Error(
          `espeak-ng failed (exit ${result.exitCode}): ${result.stderr.trim().slice(0, 200)}`,
        );
      }
      const pcm = resamplePcm16({ pcm: parseWavPcm16({ wav: result.stdout }) });
      return {
        audio: pcm16ToBytes({ samples: pcm.samples }),
        format: "pcm_s16le_8k",
        durationMs: Math.round((pcm.samples.length / pcm.sampleRate) * 1000),
      };
    },
  };
}
