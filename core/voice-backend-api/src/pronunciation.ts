/**
 * Pronunciations: how a word is spoken. Administrators add their own words in
 * the speech library settings; the platform hands the ones that occur in a
 * text to the engine with every `synthesize` call, and an engine contributes
 * its own built-in ones. An engine applies the kinds it understands:
 * `respelling` is ordinary words (an engine that speaks text substitutes them);
 * `ipa` is phonemes (only an engine that works on
 * phonemes can use it, others ignore it).
 */
export interface PronunciationOverride {
  word: string;
  kind: "respelling" | "ipa";
  value: string;
}

const escapeRegex = (value: string) =>
  value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** The overrides whose word occurs in `text` (whole word, ignoring case); the later entry of a word wins. Stable order. */
export function matchingPronunciations({
  text,
  pronunciations,
}: {
  text: string;
  pronunciations: readonly PronunciationOverride[];
}): PronunciationOverride[] {
  const byWord = new Map<string, PronunciationOverride>();
  for (const entry of pronunciations)
    byWord.set(entry.word.toLowerCase(), entry);
  return [...byWord.values()]
    .filter((entry) =>
      new RegExp(
        String.raw`(?<![\p{L}\p{N}])${escapeRegex(entry.word)}(?![\p{L}\p{N}])`,
        "iu",
      ).test(text),
    )
    .toSorted((a, b) =>
      a.word.toLowerCase().localeCompare(b.word.toLowerCase()),
    );
}
