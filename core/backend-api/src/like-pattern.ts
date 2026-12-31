/**
 * Escape `\`, `%` and `_` so a value matches itself in a SQL `LIKE` /
 * `ILIKE` pattern (Postgres's default escape character is `\`). Without it a
 * search for `a_b` also matches `aXb`, and a prefix match over identifiers can
 * pick up rows that belong to something else.
 */
export function escapeLikePattern(value: string): string {
  return value.replaceAll(/[\\%_]/g, (c) => `\\${c}`);
}

/** An `ILIKE` pattern matching `value` anywhere: `%<escaped>%`. */
export function containsPattern(value: string): string {
  return `%${escapeLikePattern(value)}%`;
}

/** A `LIKE` pattern matching values that start with `value`. */
export function prefixPattern(value: string): string {
  return `${escapeLikePattern(value)}%`;
}
