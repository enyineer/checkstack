/**
 * A typed object as a plain `Record<string, unknown>` (a shallow copy), for a
 * JSON / jsonb boundary or a generic walk over an object's fields.
 *
 * An interface has no index signature, so it is not assignable to
 * `Record<string, unknown>`; the tempting `value as unknown as Record<...>`
 * erases the type with a cast that also accepts a non-object (a string, an
 * array) without complaint. `toRecord` only accepts an object and says what
 * it does. `scripts/no-record-erase-casts.test.ts` rejects the cast.
 */
export function toRecord<T extends object>(value: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value));
}
