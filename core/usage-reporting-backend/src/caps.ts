/**
 * Per-day caps on DISTINCT stored keys. `recordUiEvents` and
 * `recordClientErrors` are callable by any signed-in user, so without a cap one
 * could grow the daily tables without bound. Counts of keys already stored
 * keep growing; only NEW distinct keys beyond the cap are dropped.
 */
export const MAX_COUNTER_KEYS_PER_DAY = 2000;
export const MAX_ERROR_FINGERPRINTS_PER_DAY = 500;

/**
 * The rows to write: every row for a key already stored, plus as many new
 * keys as still fit under `cap`. Pure and order-preserving.
 */
export function selectWithinCap<T>({
  rows,
  keyOf,
  existingKeys,
  cap,
  exemptKeys,
}: {
  rows: readonly T[];
  keyOf: (row: T) => string;
  /** Distinct keys already stored for the day. */
  existingKeys: ReadonlySet<string>;
  cap: number;
  /** Bookkeeping keys that are always admitted and never use up room. */
  exemptKeys?: ReadonlySet<string>;
}): T[] {
  let room = cap - [...existingKeys].filter((key) => !exemptKeys?.has(key)).length;
  const accepted: T[] = [];
  const admitted = new Set<string>();
  for (const row of rows) {
    const key = keyOf(row);
    if (exemptKeys?.has(key) || existingKeys.has(key) || admitted.has(key)) {
      accepted.push(row);
    } else if (room > 0) {
      room -= 1;
      admitted.add(key);
      accepted.push(row);
    }
  }
  return accepted;
}
