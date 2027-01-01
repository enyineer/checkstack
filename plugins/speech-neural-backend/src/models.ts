import { readFile } from "node:fs/promises";
import {
  closeUpPunctuation,
  GERMAN_PRONUNCIATIONS,
  germanIpaToPhonemes,
} from "./german-pronunciations";
import { readNpz } from "./npz";
import type { EnglishVariant, OnnxTtsSpec } from "./onnx-tts-engine";

/**
 * The model families the speech library installs. Artifact ids (the keys of
 * `files`) are the ones pinned in `library/entries.ts`.
 */

export const KOKORO_ENTRY_ID = "kokoro";
export const KITTEN_ENTRY_ID = "kitten";
/** The German fine-tune of Kokoro, a library entry of its own (see `entries.ts`). */
export const KOKORO_GERMAN_ENTRY_ID = "kokoro-german";
/** The library entry (the eSpeak NG program) that Kokoro's multilingual variant installs and runs. */
export const KOKORO_REQUIRES_ENTRY = "espeak-ng";

/**
 * Kokoro voices offered here. The first letter of the id is the language
 * (`a` American English, `b` British English, `e` Spanish, `f` French, `h`
 * Hindi, `i` Italian, `p` Brazilian Portuguese), the second the gender (grades
 * from the Kokoro voice list). `pack` is the install variant that brings the
 * voice: "english" with every install, "multilingual" only with the variant
 * that uses eSpeak NG. The language decides the phonemizer: see
 * {@link kokoroPhonemizerOf}.
 */
export const KOKORO_VOICES = [
  {
    id: "af_heart",
    label: "Heart (female)",
    description: "Best rated Kokoro voice (grade A). The default.",
    language: "en-US",
    defaultSpeed: 0.9,
    pack: "english",
  },
  {
    id: "af_bella",
    label: "Bella (female)",
    description: "Highly rated (grade A-).",
    language: "en-US",
    defaultSpeed: 0.9,
    pack: "english",
  },
  {
    id: "af_nicole",
    label: "Nicole (female)",
    description: "Soft and calm (grade B-).",
    language: "en-US",
    defaultSpeed: 1.1,
    pack: "english",
  },
  {
    id: "am_michael",
    label: "Michael (male)",
    description: "The most natural male voice (grade C+).",
    language: "en-US",
    defaultSpeed: 1,
    pack: "english",
  },
  {
    id: "am_fenrir",
    label: "Fenrir (male)",
    description: "Deeper male voice (grade C+).",
    language: "en-US",
    defaultSpeed: 1,
    pack: "english",
  },
  {
    id: "bf_emma",
    label: "Emma (female)",
    description: "The best rated British voice (grade B-).",
    language: "en-GB",
    defaultSpeed: 0.9,
    pack: "english",
  },
  {
    id: "bf_isabella",
    label: "Isabella (female)",
    description: "Warm British voice (grade C).",
    language: "en-GB",
    defaultSpeed: 0.9,
    pack: "english",
  },
  {
    id: "bm_george",
    label: "George (male)",
    description: "Steady British male voice (grade C).",
    language: "en-GB",
    defaultSpeed: 0.9,
    pack: "english",
  },
  {
    id: "bm_fable",
    label: "Fable (male)",
    description: "Storyteller-like British male voice (grade C).",
    language: "en-GB",
    defaultSpeed: 0.8,
    pack: "english",
  },
  {
    // The default speeds of the voices that are neither English nor German are
    // derived from their measured pace, not from listening to them.
    id: "ef_dora",
    label: "Dora (female)",
    description: "Spanish.",
    language: "es",
    defaultSpeed: 0.8,
    pack: "multilingual",
  },
  {
    id: "em_alex",
    label: "Alex (male)",
    description: "Spanish.",
    language: "es",
    defaultSpeed: 0.8,
    pack: "multilingual",
  },
  {
    id: "ff_siwis",
    label: "Siwis (female)",
    description: "French, the best rated non-English voice (grade B-).",
    language: "fr-FR",
    defaultSpeed: 0.9,
    pack: "multilingual",
  },
  {
    id: "hf_alpha",
    label: "Alpha (female)",
    description: "Hindi (grade C).",
    language: "hi",
    defaultSpeed: 0.9,
    pack: "multilingual",
  },
  {
    id: "hm_omega",
    label: "Omega (male)",
    description: "Hindi (grade C).",
    language: "hi",
    defaultSpeed: 0.9,
    pack: "multilingual",
  },
  {
    id: "if_sara",
    label: "Sara (female)",
    description: "Italian (grade C).",
    language: "it",
    defaultSpeed: 0.8,
    pack: "multilingual",
  },
  {
    id: "im_nicola",
    label: "Nicola (male)",
    description: "Italian (grade C).",
    language: "it",
    defaultSpeed: 0.8,
    pack: "multilingual",
  },
  {
    id: "pf_dora",
    label: "Dora (female)",
    description: "Brazilian Portuguese.",
    language: "pt-BR",
    defaultSpeed: 0.8,
    pack: "multilingual",
  },
  {
    id: "pm_alex",
    label: "Alex (male)",
    description: "Brazilian Portuguese.",
    language: "pt-BR",
    defaultSpeed: 0.8,
    pack: "multilingual",
  },
] as const;

/** How the text of a voice becomes phonemes: misaki-js (English, no GPL) or the eSpeak NG program (every other language). */
export type KokoroPhonemizer =
  | { engine: "misaki"; variant: EnglishVariant }
  | { engine: "espeak"; language: string };

/** The eSpeak NG voice that reads a Kokoro language. */
const ESPEAK_LANGUAGE: Record<string, string> = {
  es: "es",
  fr: "fr-fr",
  hi: "hi",
  it: "it",
  pt: "pt-br",
};

/**
 * British voices (`bf_*`, `bm_*`) use the British dictionary and the other
 * English voices the American one; every other language goes through eSpeak NG.
 */
export function kokoroPhonemizerOf({
  voice,
}: {
  voice: string;
}): KokoroPhonemizer {
  const found = KOKORO_VOICES.find((candidate) => candidate.id === voice);
  const base = (found?.language ?? "en-US").split("-")[0]!;
  if (base !== "en") {
    const language = ESPEAK_LANGUAGE[base];
    if (language) return { engine: "espeak", language };
  }
  return {
    engine: "misaki",
    variant: voice.startsWith("bf_") || voice.startsWith("bm_") ? "gb" : "us",
  };
}

/** The voice ids that come with a language pack of the entry. */
export function kokoroPackVoiceIds({
  pack,
}: {
  pack: "english" | "multilingual";
}): string[] {
  return KOKORO_VOICES.filter(
    (voice) => pack === "multilingual" || voice.pack === "english",
  ).map((voice) => voice.id);
}

/** Kitten voices, with the description of the model card. */
export const KITTEN_VOICES = [
  {
    id: "eleanor",
    label: "Eleanor (female)",
    description: "Somber historian.",
    language: "en-US",
    defaultSpeed: 0.8,
  },
  {
    id: "martha",
    label: "Martha (female)",
    description: "Weathered radio journalist.",
    language: "en-US",
    defaultSpeed: 0.8,
  },
  {
    id: "serena",
    label: "Serena (female)",
    description: "Gentle yoga instructor.",
    language: "en-US",
    defaultSpeed: 0.8,
  },
  {
    id: "iris",
    label: "Iris (female)",
    description: "Hushed museum guide.",
    language: "en-US",
    defaultSpeed: 0.8,
  },
  {
    id: "grace",
    label: "Grace (female)",
    description: "Soothing nurse.",
    language: "en-US",
    defaultSpeed: 0.8,
  },
  {
    id: "edith",
    label: "Edith (female)",
    description: "Elderly grandmother, soft.",
    language: "en-US",
    defaultSpeed: 0.8,
  },
  {
    id: "diana",
    label: "Diana (female)",
    description: "Stern military officer.",
    language: "en-US",
    defaultSpeed: 0.8,
  },
  {
    id: "otis",
    label: "Otis (male)",
    description: "Rumbling blues musician.",
    language: "en-US",
    defaultSpeed: 0.9,
  },
  {
    id: "vincent",
    label: "Vincent (male)",
    description: "Hushed museum guide.",
    language: "en-US",
    defaultSpeed: 0.8,
  },
  {
    id: "max",
    label: "Max (male)",
    description: "Energetic sports announcer.",
    language: "en-US",
    defaultSpeed: 0.9,
  },
  {
    id: "danny",
    label: "Danny (male)",
    description: "Cheerful podcast host.",
    language: "en-US",
    defaultSpeed: 0.9,
  },
] as const;

export const KOKORO_GERMAN_VOICES = [
  {
    id: "df_anna",
    label: "Anna (female)",
    description: "German. Uses the same voice style as Kokoro's English voice Heart.",
    language: "de-DE",
    // The model's own speed is too fast to follow on a phone.
    defaultSpeed: 0.8,
  },
] as const;

async function readJson({ path }: { path: string }): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8"));
}

function vocabOf({ raw }: { raw: unknown }): Map<string, number> {
  const vocab = new Map<string, number>();
  if (typeof raw !== "object" || raw === null)
    throw new Error("The vocabulary file is not an object");
  for (const [char, id] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof id === "number") vocab.set(char, id);
  }
  return vocab;
}

function required({
  files,
  id,
}: {
  files: Record<string, string>;
  id: string;
}): string {
  const found = files[id];
  if (!found) throw new Error(`The file "${id}" is not installed`);
  return found;
}

async function readKokoroVocab({
  files,
}: {
  files: Record<string, string>;
}): Promise<ReadonlyMap<string, number>> {
  const tokenizer = (await readJson({
    path: required({ files, id: "tokenizer" }),
  })) as { model?: { vocab?: unknown } };
  return vocabOf({ raw: tokenizer.model?.vocab });
}

/** A Kokoro voice file: 256 floats per token count. */
async function readStyleTable({
  files,
  voice,
}: {
  files: Record<string, string>;
  voice: string;
}): Promise<Float32Array> {
  const bytes = await readFile(required({ files, id: `voice-${voice}` }));
  return new Float32Array(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  );
}

export const kokoroSpec: OnnxTtsSpec = {
  id: KOKORO_ENTRY_ID,
  label: "Kokoro",
  // 2: the language marks of eSpeak NG are no longer spoken.
  soundVersion: "2",
  precedence: 20,
  defaultVoice: "af_heart",
  voiceIds: KOKORO_VOICES.map((voice) => voice.id),
  phonemizerOf: kokoroPhonemizerOf,
  readVocab: readKokoroVocab,
  async readVoice({ files, voice }) {
    if (!files[`voice-${voice}`])
      throw new Error(
        `The voice "${voice}" is not installed. Install the Multilingual variant of Kokoro under Voices in the voice call settings to get the voices of other languages.`,
      );
    return readStyleTable({ files, voice });
  },
};

export const kokoroGermanSpec: OnnxTtsSpec = {
  id: KOKORO_GERMAN_ENTRY_ID,
  label: "Kokoro (German)",
  // 2: no language marks, and English words with German sounds.
  soundVersion: "2",
  precedence: 15,
  defaultVoice: KOKORO_GERMAN_VOICES[0].id,
  voiceIds: KOKORO_GERMAN_VOICES.map((voice) => voice.id),
  locales: ["de"],
  phonemizerOf: () => ({ engine: "espeak", language: "de" }),
  pronunciations: GERMAN_PRONUNCIATIONS,
  ipaToPhonemes: germanIpaToPhonemes,
  finishPhonemes: closeUpPunctuation,
  readVocab: readKokoroVocab,
  readVoice: readStyleTable,
};

export const kittenSpec: OnnxTtsSpec = {
  id: KITTEN_ENTRY_ID,
  label: "Kitten TTS",
  precedence: 18,
  defaultVoice: "eleanor",
  voiceIds: KITTEN_VOICES.map((voice) => voice.id),
  async readVocab({ files }) {
    return vocabOf({
      raw: await readJson({ path: required({ files, id: "vocab" }) }),
    });
  },
  async readVoice({ files, voice }) {
    const arrays = readNpz({
      bytes: new Uint8Array(await readFile(required({ files, id: "voices" }))),
    });
    const table = arrays.get(voice);
    if (!table) throw new Error(`The voice pack has no voice "${voice}"`);
    return table;
  },
};
