/**
 * Pure decision logic for the navigation store. The Postgres store and the
 * test store both delegate here, so the rules (star cap, idempotent star,
 * reorder ownership, recent pruning) are unit-tested once and enforced the
 * same way on every path.
 */

/** What starring a key should do, given the user's current starred rows. */
export type StarPlan =
  | { action: "update" }
  | { action: "insert"; position: number }
  | { action: "reject" };

/**
 * Starring is idempotent: a key that is already starred keeps its position
 * (only its label/target are refreshed). A new key is appended after the
 * highest position, unless the user already has `limit` starred items.
 */
export function planStar({
  existing,
  key,
  limit,
}: {
  existing: ReadonlyArray<{ key: string; position: number }>;
  key: string;
  limit: number;
}): StarPlan {
  if (existing.some((row) => row.key === key)) return { action: "update" };
  if (existing.length >= limit) return { action: "reject" };
  let maxPosition = -1;
  for (const row of existing) maxPosition = Math.max(maxPosition, row.position);
  return { action: "insert", position: maxPosition + 1 };
}

/**
 * New positions for a reorder. The requested keys come first, in the given
 * order (duplicates and keys the user does not own are ignored); owned keys
 * that were left out keep their relative order after them. Returns only the
 * rows whose position actually changes.
 */
export function planReorder({
  owned,
  keys,
}: {
  owned: ReadonlyArray<{ key: string; position: number }>;
  keys: ReadonlyArray<string>;
}): Array<{ key: string; position: number }> {
  const ownedByKey = new Map(owned.map((row) => [row.key, row]));
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    if (!ownedByKey.has(key) || seen.has(key)) continue;
    seen.add(key);
    ordered.push(key);
  }
  const rest = owned
    .filter((row) => !seen.has(row.key))
    .toSorted((a, b) => a.position - b.position);
  for (const row of rest) ordered.push(row.key);

  const changes: Array<{ key: string; position: number }> = [];
  for (const [position, key] of ordered.entries()) {
    if (ownedByKey.get(key)?.position !== position) {
      changes.push({ key, position });
    }
  }
  return changes;
}

/**
 * Keys of recent rows to delete so only the `limit` most recently visited
 * remain (ties broken by key for a deterministic result).
 */
export function selectRecentToPrune({
  rows,
  limit,
}: {
  rows: ReadonlyArray<{ key: string; visitedAt: Date }>;
  limit: number;
}): string[] {
  if (rows.length <= limit) return [];
  return rows
    .toSorted(
      (a, b) =>
        b.visitedAt.getTime() - a.visitedAt.getTime() ||
        (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
    )
    .slice(limit)
    .map((row) => row.key);
}
