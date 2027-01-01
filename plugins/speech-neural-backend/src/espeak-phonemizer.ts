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
  "This voice needs eSpeak NG. Install the Multilingual variant of Kokoro under Voices in the voice call settings.";

const TIMEOUT_MS = 10_000;
const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;

/**
 * eSpeak NG's IPA (with `--tie=^` between the letters of an affricate or
 * diphthong) as Kokoro's tokenizer expects it. This is the replacement table of
 * misaki's `EspeakG2P` (hexgrad/misaki, `espeak.py`, Apache-2.0), the
 * phonemizer the Kokoro reference pipeline uses for Spanish, French, Hindi,
 * Italian and Brazilian Portuguese: ties are folded into Kokoro's single
 * symbols, the remaining ties and hyphens are removed. Symbols the vocabulary
 * lacks are dropped when the tokens are built (`tokenIds`).
 */
const ESPEAK_TO_KOKORO: ReadonlyArray<readonly [string, string]> = [
  ["a^ɪ", "I"],
  ["a^ʊ", "W"],
  ["d^z", "ʣ"],
  ["d^ʒ", "ʤ"],
  ["e^ɪ", "A"],
  ["o^ʊ", "O"],
  ["ə^ʊ", "Q"],
  ["s^s", "S"],
  ["t^s", "ʦ"],
  ["t^ʃ", "ʧ"],
  ["ɔ^ɪ", "Y"],
];

/**
 * eSpeak NG marks a word it reads in another language: "(en)wˈɛbsaɪt(de)", with
 * the tie between the letters of the mark when `--tie` is set: "(^e^n)". The
 * marks are no sounds; left in, the voice says them ("en website de").
 */
const LANGUAGE_MARK = /\(\^?[a-z](?:[\^-]*[a-z0-9])*\)/g;
const ENGLISH_SPAN = /\(\^?e\^?n[a-z0-9^-]*\)(.*?)(?=\(\^?[a-z][a-z0-9^-]*\)|$)/gm;

/**
 * English sounds as a German says them, in Kokoro's symbols: the German voice
 * never learned the sounds of English, so a name like "Schwifty" or "Network"
 * came out as a mumble.
 */
const ENGLISH_TO_GERMAN: ReadonlyArray<readonly [RegExp, string]> = [
  [/ɜː/g, "œɾ"],
  [/w/g, "v"],
  [/ɹ/g, "ɾ"],
  [/θ/g, "s"],
  [/ð/g, "z"],
  [/ʌ/g, "a"],
  [/æ/g, "ɛ"],
  [/ɒ/g, "ɔ"],
  [/ɑː/g, "aː"],
  [/[QO]/g, "oː"],
  [/i(?!ː)/g, "iː"],
];

/** The marks that end a clause: eSpeak NG drops them, Kokoro uses them for pauses and intonation, so they are kept. */
const PUNCTUATION = /([;:,.!?¡¿—…"“”«»]+)/;

/** One piece of a text: words to phonemize, or the punctuation between them. */
export type EspeakPiece =
  { kind: "words"; text: string } | { kind: "mark"; text: string };

/** Splits a text into the words eSpeak NG phonemizes and the punctuation that is kept. Parentheses become angle quotes so they survive. */
export function piecesOf({ text }: { text: string }): EspeakPiece[] {
  const prepared = text
    .replaceAll("«", "\u201C")
    .replaceAll("»", "\u201D")
    .replaceAll("(", "«")
    .replaceAll(")", "»");
  return prepared
    .split(PUNCTUATION)
    .filter((part) => part.trim() !== "")
    .map((part) =>
      PUNCTUATION.test(part)
        ? { kind: "mark" as const, text: part.trim() }
        : { kind: "words" as const, text: part.trim() },
    );
}

function englishAsGerman({ ipa }: { ipa: string }): string {
  let result = ipa;
  for (const [from, to] of ESPEAK_TO_KOKORO)
    result = result.replaceAll(from, to);
  for (const [from, to] of ENGLISH_TO_GERMAN)
    result = result.replaceAll(from, to);
  return result;
}

/**
 * The IPA of one chunk as Kokoro's phonemes (before unknown symbols are
 * dropped). German needs two more steps: "ç" (ich, nicht) is composed again,
 * because the model knows it as one symbol, and the short "ʏ", which the model
 * lacks, becomes a long "yː": with a plain "y" the voice says "kenne" for
 * "kümmere". Words it reads as English get German sounds as well. Other
 * languages are left as they were.
 */
export function espeakIpaToKokoro({
  ipa,
  language,
}: {
  ipa: string;
  language?: string;
}): string {
  // Decomposed, so a nasal vowel ("ĩ") is its vowel plus a tilde the vocabulary drops, not a symbol it lacks.
  const german = language?.split("-")[0] === "de";
  let result = ipa
    .normalize("NFD")
    .replaceAll(ENGLISH_SPAN, (_match, words: string) =>
      german ? englishAsGerman({ ipa: words }) : words,
    )
    .replaceAll(LANGUAGE_MARK, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(" ");
  for (const [from, to] of ESPEAK_TO_KOKORO)
    result = result.replaceAll(from, to);
  if (german)
    result = result.replaceAll("c\u0327", "ç").replaceAll("ʏ", "yː");
  return result
    .replaceAll("^", "")
    .replaceAll("-", "")
    .replaceAll("«", "(")
    .replaceAll("»", ")");
}

/** Phonemes and punctuation put back together: marks stick to the word before them. */
export function assemblePieces({
  pieces,
  phonemes,
}: {
  pieces: readonly EspeakPiece[];
  /** The phonemes of the `words` pieces, in order. */
  phonemes: readonly string[];
}): string {
  let spoken = 0;
  let out = "";
  for (const piece of pieces) {
    if (piece.kind === "mark") {
      // An opening mark starts after a space, a closing one sticks to the word before it.
      if (out !== "" && /^[«“¡¿]/.test(piece.text) && !/\s$/.test(out))
        out += " ";
      out += piece.text;
      continue;
    }
    const ps = (phonemes[spoken++] ?? "").trim();
    if (ps === "") continue;
    out += (out === "" || /[«“¡¿]$/.test(out) ? "" : " ") + ps;
  }
  return out.trim().replaceAll("«", "(").replaceAll("»", ")");
}

export function createEspeakPhonemizer({
  program,
  runner = bunEspeakRunner,
  missingReason = ESPEAK_REQUIRED_REASON,
}: {
  /** What to say while the program is not installed. */
  missingReason?: string;
  /** The installed eSpeak NG program on this server, or undefined while it is not there. */
  program: () => Promise<SpeechProgram | undefined>;
  runner?: EspeakRunner;
}): EspeakPhonemizeFn {
  return async ({ text, language }) => {
    if (!LANGUAGE_PATTERN.test(language))
      throw new Error(`Invalid language "${language}"`);
    const installed = await program();
    if (!installed) throw new Error(missingReason);
    const run = async (input: string) => {
      // An argument array, no shell; `--` so text starting with "-" is text.
      const result = await runner.run({
        command: installed.command,
        args: [
          "-q",
          "--ipa",
          "--tie=^",
          "-v",
          language,
          "--",
          input,
        ],
        env: installed.env,
        timeoutMs: TIMEOUT_MS,
      });
      if (result.exitCode !== 0)
        throw new Error(
          `eSpeak NG failed (exit ${result.exitCode}): ${result.stderr.trim().slice(0, 200)}`,
        );
      return result.stdout;
    };
    const convert = (args: { ipa: string }) =>
      espeakIpaToKokoro({ ...args, language });
    const pieces = piecesOf({ text });
    const words = pieces.filter((piece) => piece.kind === "words");
    if (words.length === 0) return assemblePieces({ pieces, phonemes: [] });
    // One run for all chunks (one output line each); a chunk that eSpeak NG splits itself is run alone.
    const output = await run(words.map((piece) => piece.text).join("\n"));
    const lines = output.split(/\r?\n/).filter((line) => line.trim() !== "");
    const phonemes =
      lines.length === words.length
        ? lines.map((line) => convert({ ipa: line }))
        : await Promise.all(
            words.map(async (piece) =>
              convert({ ipa: await run(piece.text) }),
            ),
          );
    return assemblePieces({ pieces, phonemes });
  };
}
