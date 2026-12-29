/**
 * Text and JSON as PostgreSQL can store them.
 *
 * A `jsonb` column rejects the character U+0000 and unpaired surrogates. Both
 * reach a run result from outside: a binary protocol greeting, a script's raw
 * output, a message cut in the middle of an emoji. Without this step the whole
 * run is refused and its result is lost.
 */

/** `text` without U+0000 and with every unpaired surrogate replaced by U+FFFD. */
export function toStorableText(text: string): string {
  return text.replaceAll("\u0000", "").toWellFormed();
}

function toStorable(value: unknown): unknown {
  if (typeof value === "string") return toStorableText(value);
  if (Array.isArray(value)) return value.map((item) => toStorable(item));
  // Only plain objects are walked: a Date (or any other class instance) keeps
  // its own JSON form.
  if (value !== null && typeof value === "object") {
    const prototype: unknown = Object.getPrototypeOf(value);
    if (prototype === Object.prototype || prototype === null) {
      return toStorableRecord(value as Record<string, unknown>);
    }
  }
  return value;
}

/** A JSON object with every key and text in it storable, at any depth. */
export function toStorableRecord(
  record: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).map(([key, value]) => [
      toStorableText(key),
      toStorable(value),
    ]),
  );
}
