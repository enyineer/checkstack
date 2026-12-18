import { readFile } from "node:fs/promises";
import { readNpz } from "./npz";
import type { OnnxTtsSpec } from "./onnx-tts-engine";

/**
 * The model families the speech library installs. Artifact ids (the keys of
 * `files`) are the ones pinned in `library/entries.ts`.
 */

export const KOKORO_ENTRY_ID = "kokoro";
export const KITTEN_ENTRY_ID = "kitten";

/** Kokoro voices offered here: `af_*` American female, `am_*` American male (grades from the Kokoro voice list). */
export const KOKORO_VOICES = [
  {
    id: "af_heart",
    label: "Heart (female)",
    description: "Best rated Kokoro voice (grade A). The default.",
  },
  {
    id: "af_bella",
    label: "Bella (female)",
    description: "Highly rated (grade A-).",
  },
  {
    id: "af_nicole",
    label: "Nicole (female)",
    description: "Soft and calm (grade B-).",
  },
  {
    id: "am_michael",
    label: "Michael (male)",
    description: "The most natural male voice (grade C+).",
  },
  {
    id: "am_fenrir",
    label: "Fenrir (male)",
    description: "Deeper male voice (grade C+).",
  },
] as const;

/** Kitten voices, with the description of the model card. */
export const KITTEN_VOICES = [
  {
    id: "eleanor",
    label: "Eleanor (female)",
    description: "Somber historian.",
  },
  {
    id: "martha",
    label: "Martha (female)",
    description: "Weathered radio journalist.",
  },
  {
    id: "serena",
    label: "Serena (female)",
    description: "Gentle yoga instructor.",
  },
  { id: "iris", label: "Iris (female)", description: "Hushed museum guide." },
  { id: "grace", label: "Grace (female)", description: "Soothing nurse." },
  {
    id: "edith",
    label: "Edith (female)",
    description: "Elderly grandmother, soft.",
  },
  {
    id: "diana",
    label: "Diana (female)",
    description: "Stern military officer.",
  },
  { id: "otis", label: "Otis (male)", description: "Rumbling blues musician." },
  {
    id: "vincent",
    label: "Vincent (male)",
    description: "Hushed museum guide.",
  },
  {
    id: "max",
    label: "Max (male)",
    description: "Energetic sports announcer.",
  },
  { id: "danny", label: "Danny (male)", description: "Cheerful podcast host." },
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

export const kokoroSpec: OnnxTtsSpec = {
  id: KOKORO_ENTRY_ID,
  displayName: "Kokoro",
  priority: 20,
  defaultVoice: "af_heart",
  voiceIds: KOKORO_VOICES.map((voice) => voice.id),
  async readVocab({ files }) {
    const tokenizer = (await readJson({
      path: required({ files, id: "tokenizer" }),
    })) as { model?: { vocab?: unknown } };
    return vocabOf({ raw: tokenizer.model?.vocab });
  },
  async readVoice({ files, voice }) {
    const bytes = await readFile(required({ files, id: `voice-${voice}` }));
    return new Float32Array(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    );
  },
};

export const kittenSpec: OnnxTtsSpec = {
  id: KITTEN_ENTRY_ID,
  displayName: "Kitten TTS",
  priority: 18,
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
