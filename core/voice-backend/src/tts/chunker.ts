/**
 * Splits a prompt into chunks that are synthesized one after the other, so the
 * first words are heard while the rest is still being computed: sentences
 * first, then clauses (commas, semicolons, colons) merged into chunks of about
 * MIN_WORDS to MAX_WORDS words. The first chunk is kept short for a quick start.
 * Chunk AFTER normalizing numbers and dates: "555 0142" is eight words once spoken.
 */

export const MIN_WORDS = 3;
export const MAX_WORDS = 10;
/** The first chunk is smaller, so playback starts as soon as possible. */
export const FIRST_CHUNK_MAX_WORDS = 5;

const wordCount = ({ text }: { text: string }): number =>
  text.split(/\s+/).filter(Boolean).length;

/** Sentences: break after . ! ? when whitespace follows (so "3.5" and "e.g.5" stay whole), and at line breaks. */
export function splitSentences({ text }: { text: string }): string[] {
  return text
    .split(/(?<=[.!?…]["')\]]?)\s+|\n+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "");
}

/** Clauses: break after , ; : when whitespace follows (so "1,200" stays whole). */
export function splitClauses({ text }: { text: string }): string[] {
  return text
    .split(/(?<=[,;:])\s+/)
    .map((clause) => clause.trim())
    .filter((clause) => clause !== "");
}

/** Split `words` into pieces of at most `max` words, with no tail shorter than MIN_WORDS. */
function splitLong({ clause, max }: { clause: string; max: number }): string[] {
  const words = clause.split(/\s+/).filter(Boolean);
  if (words.length <= max) return [clause];
  const pieces = Math.ceil(words.length / max);
  const size = Math.ceil(words.length / pieces);
  const out: string[] = [];
  for (let i = 0; i < words.length; i += size)
    out.push(words.slice(i, i + size).join(" "));
  return out;
}

/** The chunks of `text` in speaking order. Empty text yields none. */
export function chunkText({ text }: { text: string }): string[] {
  const chunks: string[] = [];
  const limitOf = () =>
    chunks.length === 0 ? FIRST_CHUNK_MAX_WORDS : MAX_WORDS;
  for (const sentence of splitSentences({ text })) {
    let current = "";
    const clauses = splitClauses({ text: sentence }).flatMap((clause) =>
      splitLong({ clause, max: MAX_WORDS }),
    );
    for (const clause of clauses) {
      if (current === "") {
        current = clause;
        continue;
      }
      const merged = `${current} ${clause}`;
      const fitsLimit = wordCount({ text: merged }) <= limitOf();
      const currentIsShort = wordCount({ text: current }) < MIN_WORDS;
      if (
        fitsLimit ||
        (currentIsShort && wordCount({ text: merged }) <= MAX_WORDS)
      )
        current = merged;
      else {
        chunks.push(current);
        current = clause;
      }
    }
    if (current !== "") chunks.push(current);
  }
  // A trailing fragment of one or two words joins the chunk before it.
  const last = chunks.at(-1);
  const before = chunks.at(-2);
  if (
    last !== undefined &&
    before !== undefined &&
    wordCount({ text: last }) < MIN_WORDS &&
    !/[.!?]$/.test(before)
  ) {
    chunks.splice(-2, 2, `${before} ${last}`);
  }
  return chunks;
}
