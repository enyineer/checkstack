/**
 * Shared pure helpers for numeric threshold evaluation, used by both the
 * `numeric_state` trigger and the `numeric_state` condition.
 *
 * No I/O, fully synchronous.
 */

/**
 * Resolve a numeric value from an unknown input. Accepts numbers and
 * numeric strings; everything else (null, undefined, non-numeric string,
 * object) is "no value" → null.
 */
export function toNumberOrNull(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Compare a numeric value against optional `above` / `below` bounds.
 * Returns true when the value is strictly above `above` AND/OR strictly
 * below `below` (whichever bounds are provided). With both bounds set,
 * the value must satisfy BOTH (i.e. `above < value < below` for a band,
 * or `value > above && value < below`). With neither bound, returns
 * false (a threshold with no bounds never matches).
 *
 * A null value never matches.
 */
export function matchesThreshold(args: {
  value: number | null;
  above?: number;
  below?: number;
}): boolean {
  const { value, above, below } = args;
  if (value === null) return false;
  if (above === undefined && below === undefined) return false;
  if (above !== undefined && !(value > above)) return false;
  if (below !== undefined && !(value < below)) return false;
  return true;
}
