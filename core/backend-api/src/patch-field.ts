/**
 * Partial-update ("PATCH") field semantics shared by every update handler.
 *
 * An update input field that is `.nullable().optional()` has THREE states:
 *
 * - `undefined` (omitted): leave the stored value unchanged;
 * - `null`: clear the stored value;
 * - a value: replace the stored value.
 *
 * Collapsing `null` into `undefined` (`input.x ?? undefined`) silently turns
 * "clear" into "leave unchanged", so a field that the contract documents as
 * clearable can never actually be cleared. Use {@link resolvePatchField}
 * instead; `scripts/update-null-coercion.test.ts` fails on the raw pattern.
 */
export function resolvePatchField<T, C = null>({
  value,
  cleared,
}: {
  /** The input value as received: `undefined`, `null` or a real value. */
  value: T | null | undefined;
  /**
   * What `null` means in storage. `null` for a nullable column, or the
   * column's empty value (`{}`, `[]`) for one that is stored non-null.
   */
  cleared: C;
}): T | C | undefined {
  if (value === undefined) return undefined;
  if (value === null) return cleared;
  return value;
}
