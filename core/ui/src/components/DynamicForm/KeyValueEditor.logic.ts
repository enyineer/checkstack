/**
 * Indexes of rows whose (trimmed, non-blank) key repeats an earlier row's key.
 * A key-value record cannot hold a key twice, so all but the last value would
 * be silently dropped on save; the editor flags the later rows inline instead.
 */
export function duplicateKeyIndexes(
  pairs: ReadonlyArray<{ key: string }>,
): number[] {
  const seen = new Set<string>();
  const duplicates: number[] = [];
  for (const [index, pair] of pairs.entries()) {
    const key = pair.key.trim();
    if (key === "") continue;
    if (seen.has(key)) duplicates.push(index);
    seen.add(key);
  }
  return duplicates;
}

/** The inline message for a duplicate key row. */
export function duplicateKeyMessage({ keyLabel }: { keyLabel: string }): string {
  return `This ${keyLabel.toLowerCase()} is already used above. Each ${keyLabel.toLowerCase()} can appear once.`;
}

/**
 * What the pairs say once stored: blank keys dropped, the last of a repeated
 * key winning, order ignored. Two lists with the same content differ only in
 * rows that are still being typed.
 */
export function pairsContent(
  pairs: ReadonlyArray<{ key: string; value: string }>,
): string {
  const entries = new Map<string, string>();
  for (const pair of pairs) {
    const key = pair.key.trim();
    if (key !== "") entries.set(key, pair.value);
  }
  return JSON.stringify([...entries].toSorted(([a], [b]) => (a < b ? -1 : 1)));
}
