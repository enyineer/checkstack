import { sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type * as schema from "./schema";

/**
 * Serialises "check for a duplicate, then write" across every pod.
 *
 * A duplicate guard that only READS before the insert has a race: two
 * concurrent creates both see "none yet" and both insert. This takes one
 * transaction-scoped Postgres advisory lock per collector duplicate key
 * (`CollectorStrategy.duplicateKey`) and runs `run` (the guard AND the write)
 * while holding them, so the second create waits, then sees the first one and
 * is rejected. The locks are released when the lock transaction ends, which is
 * after `run` has committed its own write; a crash releases them too, so there
 * is nothing to clean up. Keys are sorted so two requests with overlapping key
 * sets can never deadlock.
 *
 * With no keys (a collector without a duplicate concept) `run` executes
 * directly: no transaction, no lock, no extra round-trip.
 */
export async function withDuplicateLock<T>({
  database,
  keys,
  run,
}: {
  database: SafeDatabase<typeof schema>;
  keys: readonly string[];
  run: () => Promise<T>;
}): Promise<T> {
  const unique = [...new Set(keys)].toSorted();
  if (unique.length === 0) return run();
  return database.transaction(async (tx) => {
    for (const key of unique) {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`healthcheck.duplicate:${key}`}, 0))`,
      );
    }
    return run();
  });
}
