import type { PronunciationOverride } from "@checkstack/voice-backend-api";

/** One piece of the text to speak: words for the G2P, or phonemes to use as they are. */
export type SpeechSegment =
  { kind: "text"; text: string } | { kind: "phonemes"; phonemes: string };

/** Standard IPA diphthongs and affricates in the single letters the Kokoro vocabulary uses. */
export function ipaToPhonemes({ ipa }: { ipa: string }): string {
  return ipa
    .replaceAll("eɪ", "A")
    .replaceAll("aɪ", "I")
    .replaceAll("oʊ", "O")
    .replaceAll("aʊ", "W")
    .replaceAll("ɔɪ", "Y")
    .replaceAll("dʒ", "ʤ")
    .replaceAll("tʃ", "ʧ")
    .replaceAll("ɝ", "ɜɹ")
    .replaceAll("g", "ɡ")
    .replaceAll("r", "ɹ")
    .replaceAll(/[/[\]]/g, "");
}

function escapeRegex({ value }: { value: string }): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/**
 * Split `text` into segments, replacing words that have a pronunciation:
 * `ipa` by phonemes, `respelling` by its words. Later entries of a word win;
 * matching ignores case and needs whole words.
 */
export function segmentsOf({
  text,
  pronunciations,
  toPhonemes = ipaToPhonemes,
}: {
  text: string;
  pronunciations: readonly PronunciationOverride[];
  /** How the IPA of an entry becomes the model's symbols. */
  toPhonemes?: (args: { ipa: string }) => string;
}): SpeechSegment[] {
  const byWord = new Map<string, PronunciationOverride>();
  for (const entry of pronunciations)
    byWord.set(entry.word.toLowerCase(), entry);
  const words = [...byWord.keys()].toSorted((a, b) => b.length - a.length);
  const segments: SpeechSegment[] = [];
  const pushText = (value: string) => {
    if (value.trim() === "") return;
    const last = segments.at(-1);
    if (last?.kind === "text") last.text += value;
    else segments.push({ kind: "text", text: value });
  };
  if (words.length === 0) {
    pushText(text);
    return segments;
  }
  const pattern = new RegExp(
    String.raw`(?<![\p{L}\p{N}])(${words.map((word) => escapeRegex({ value: word })).join("|")})(?![\p{L}\p{N}])`,
    "giu",
  );
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    pushText(text.slice(cursor, match.index));
    const entry = byWord.get(match[1]!.toLowerCase())!;
    if (entry.kind === "ipa")
      segments.push({
        kind: "phonemes",
        phonemes: toPhonemes({ ipa: entry.value }),
      });
    else pushText(` ${entry.value} `);
    cursor = match.index + match[0].length;
  }
  pushText(text.slice(cursor));
  return segments.map((segment) =>
    segment.kind === "text"
      ? { kind: "text" as const, text: segment.text.replaceAll(/\s{2,}/g, " ") }
      : segment,
  );
}
