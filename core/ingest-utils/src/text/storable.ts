/**
 * Text a sender chose, made storable. PostgreSQL refuses U+0000 and unpaired
 * surrogates (half an emoji, from a cut-off text) in text and jsonb, and an index
 * key above 2704 bytes. All items of one flush share a transaction, so one such
 * text would lose the data of everybody else in it.
 */

const REPLACEMENT = "\uFFFD";

/** One text: what cannot be stored becomes the replacement character. */
export function storableText(text: string): string {
  return text.toWellFormed().replaceAll("\u0000", REPLACEMENT);
}

/** {@link storableText} cut to at most `maxBytes` of UTF-8, for an indexed column. */
export function storableKey({
  text,
  maxBytes,
}: {
  text: string;
  maxBytes: number;
}): string {
  const clean = storableText(text);
  // A UTF-16 unit takes at most three bytes, so a short text always fits.
  if (clean.length * 3 <= maxBytes) return clean;
  const { read } = new TextEncoder().encodeInto(clean, new Uint8Array(maxBytes));
  return clean.slice(0, read);
}

function storableValue(value: unknown): unknown {
  if (typeof value === "string") return storableText(value);
  if (Array.isArray(value)) return value.map((item) => storableValue(item));
  if (typeof value === "object" && value !== null && !(value instanceof Date)) {
    return storableRecord({ ...value });
  }
  return value;
}

/** {@link storableText} for every text in a JSON-like object, keys included. */
export function storableRecord(
  record: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      storableText(key),
      storableValue(value),
    ]),
  );
}
