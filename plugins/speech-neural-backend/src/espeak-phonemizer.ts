import type { SpeechProgram } from "@checkstack/voice-backend-api";

/**
 * Phonemes for the languages Kokoro speaks besides English, from the eSpeak NG
 * PROGRAM the speech library installed (GPL-3.0). It is never linked, bundled
 * or vendored: it is run as a separate process with an argument array, and
 * only on a server where an administrator installed Kokoro's multilingual
 * variant (which installs eSpeak NG from the Alpine mirror on request).
 */

export type EspeakPhonemizeFn = (args: {
  text: string;
  /** An eSpeak NG voice: `es`, `fr-fr`, `pt-br`. */
  language: string;
}) => Promise<string>;

/** What the phonemizer needs from the OS: a test seam, Bun's in production. */
export interface EspeakRunner {
  run(args: {
    command: string;
    args: string[];
    env: Record<string, string>;
    timeoutMs: number;
  }): Promise<{ stdout: string; stderr: string; exitCode: number }>;
}

export const bunEspeakRunner: EspeakRunner = {
  run: async ({ command, args, env, timeoutMs }) => {
    const proc = Bun.spawn([command, ...args], {
      env,
      stdout: "pipe",
      stderr: "pipe",
      timeout: timeoutMs,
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

export const ESPEAK_REQUIRED_REASON =
  "This voice needs eSpeak NG. Install the Multilingual variant of Kokoro in the speech library (voice call settings).";

const TIMEOUT_MS = 10_000;
const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;

/**
 * eSpeak NG's IPA as Kokoro's tokenizer takes it: clause lines joined with a
 * space, tie bars removed. Symbols the model's vocabulary lacks (such as the
 * combining tilde of French nasal vowels) are dropped when the tokens are
 * built, so they are not handled here.
 */
export function espeakIpaToKokoro({ ipa }: { ipa: string }): string {
  return ipa
    .replaceAll(/[\u0361\u035c^‿\u200d]/g, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(" ");
}

export function createEspeakPhonemizer({
  program,
  runner = bunEspeakRunner,
}: {
  /** The installed eSpeak NG program on this server, or undefined while it is not there. */
  program: () => Promise<SpeechProgram | undefined>;
  runner?: EspeakRunner;
}): EspeakPhonemizeFn {
  return async ({ text, language }) => {
    if (!LANGUAGE_PATTERN.test(language))
      throw new Error(`Invalid language "${language}"`);
    const installed = await program();
    if (!installed) throw new Error(ESPEAK_REQUIRED_REASON);
    // An argument array, no shell; `--` so text starting with "-" is text.
    const result = await runner.run({
      command: installed.command,
      args: ["-q", "--ipa", "-v", language, "--", text],
      env: installed.env,
      timeoutMs: TIMEOUT_MS,
    });
    if (result.exitCode !== 0)
      throw new Error(
        `eSpeak NG failed (exit ${result.exitCode}): ${result.stderr.trim().slice(0, 200)}`,
      );
    return espeakIpaToKokoro({ ipa: result.stdout });
  };
}
