import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  parseWavPcm16,
  pcm16ToBytes,
  prepareSpeechText,
  resamplePcm16,
  supportsLocale,
  type SpeechProgram,
  type SynthesizeArgs,
  type TtsEngine,
  type TtsResult,
} from "@checkstack/voice-backend-api";

export const FLITE_MISSING_REASON =
  "Flite is not installed. An administrator can install it under Voices in the voice call settings.";
const FLITE_TIMEOUT_MS = 15_000;

/** What the engine needs to run the program: a test seam, Bun's in production. */
export interface FliteRuntime {
  run(args: {
    command: string;
    args: string[];
    env: Record<string, string>;
    timeoutMs: number;
  }): Promise<{ stdout: Uint8Array; stderr: string; exitCode: number }>;
}

export const bunFliteRuntime: FliteRuntime = {
  run: async ({ command, args, env, timeoutMs }) => {
    const proc = Bun.spawn([command, ...args], {
      env,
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

/** Text to speech over the installed `flite` (BSD-style license). English only. */
export function createFliteEngine({
  program,
  runtime = bunFliteRuntime,
}: {
  /** The installed program on this server, or undefined while it is not installed. */
  program: () => Promise<SpeechProgram | undefined>;
  runtime?: FliteRuntime;
}): TtsEngine {
  return {
    id: "flite",
    label: "Flite",
    precedence: 5,
    libraryEntryId: "flite",
    locales: ["en"],
    speedRange: { min: 0.7, max: 1.3 },
    async checkAvailable() {
      return (await program())
        ? { available: true as const }
        : { available: false as const, reason: FLITE_MISSING_REASON };
    },
    async synthesize({
      text,
      locale,
      speed = 1,
    }: SynthesizeArgs): Promise<TtsResult> {
      const installed = await program();
      if (!installed) throw new Error(FLITE_MISSING_REASON);
      if (!supportsLocale({ declared: ["en"], locale })) {
        throw new Error(`Flite speaks English only, not "${locale}"`);
      }
      const speech = prepareSpeechText({ text });
      const dir = await mkdtemp(path.join(tmpdir(), "checkstack-flite-"));
      try {
        const wavPath = path.join(dir, "prompt.wav");
        const result = await runtime.run({
          command: installed.command,
          // `-t` takes the text as the next argument, so a leading "-" is text.
          args: [
            "-voice",
            "kal16",
            // Flite stretches the duration of the sounds: longer is slower.
            ...(speed === 1
              ? []
              : ["--setf", `duration_stretch=${Number((1 / speed).toFixed(3))}`]),
            "-t",
            speech,
            "-o",
            wavPath,
          ],
          env: installed.env,
          timeoutMs: FLITE_TIMEOUT_MS,
        });
        if (result.exitCode !== 0) {
          throw new Error(
            `flite failed (exit ${result.exitCode}): ${result.stderr.trim().slice(0, 200)}`,
          );
        }
        const wav = new Uint8Array(await readFile(wavPath));
        const pcm = resamplePcm16({ pcm: parseWavPcm16({ wav }) });
        return {
          audio: pcm16ToBytes({ samples: pcm.samples }),
          format: "pcm_s16le_8k",
          durationMs: Math.round((pcm.samples.length / pcm.sampleRate) * 1000),
        };
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  };
}
