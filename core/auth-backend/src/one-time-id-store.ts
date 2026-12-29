import { lt, lte, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";

/**
 * Shared-Postgres store of consumed one-time identifiers (replay protection).
 *
 * `consume` is a SINGLE atomic statement:
 *
 * ```sql
 * INSERT INTO consumed_one_time_id (key, expires_at) VALUES ($1, $2)
 * ON CONFLICT (key) DO UPDATE SET expires_at = excluded.expires_at
 *   WHERE consumed_one_time_id.expires_at <= now
 * RETURNING key
 * ```
 *
 * A row comes back when the id was never seen (insert) or its previous use has
 * expired (update); no row comes back when it is still consumed - a replay. Two
 * pods racing on the same id serialize on the primary key, so exactly one wins.
 */
export async function consumeOneTimeId({
  db,
  key,
  expiresAt,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  key: string;
  expiresAt: Date;
  now?: Date;
}): Promise<{ firstUse: boolean }> {
  const rows = await db
    .insert(schema.consumedOneTimeId)
    .values({ key, expiresAt })
    .onConflictDoUpdate({
      target: schema.consumedOneTimeId.key,
      set: { expiresAt: sql`excluded.expires_at` },
      // Through the column, so the date is written the way it was stored (UTC),
      // whatever time zone the process runs in.
      setWhere: lte(schema.consumedOneTimeId.expiresAt, now),
    })
    .returning({ key: schema.consumedOneTimeId.key });
  return { firstUse: rows.length > 0 };
}

/** Delete expired entries (idempotent; runs in the hourly prune sweep). */
export async function pruneExpiredOneTimeIds({
  db,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  now?: Date;
}): Promise<{ deletedCount: number }> {
  const deleted = await db
    .delete(schema.consumedOneTimeId)
    .where(lt(schema.consumedOneTimeId.expiresAt, now))
    .returning({ key: schema.consumedOneTimeId.key });
  return { deletedCount: deleted.length };
}
