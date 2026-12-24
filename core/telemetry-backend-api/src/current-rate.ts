import { sql, type AnyColumn, type SQL } from "drizzle-orm";

const WINDOW_SECONDS = 60;

/**
 * The per-minute rate of a stream after one more flush, for the `SET` of the
 * activity upsert.
 *
 * What the previous rate stands for fades out over one minute, and the flush
 * adds what it received. A steady stream settles at its real rate whatever the
 * flush interval is, and a burst counts as the lines it had: 60 lines received
 * at once are 60 per minute, not 60 times the flushes of a minute. The sum is
 * done in the database, so all pods that receive for a stream add up to one rate.
 */
export function rateAfterFlushSql({
  rate,
  lastFlushAt,
  flushAt,
  received,
}: {
  /** The stored rate. Must hold fractions: rounded, a slow stream never fades. */
  rate: AnyColumn;
  /** When the stored rate was written. */
  lastFlushAt: AnyColumn;
  /** When this flush happened, e.g. `excluded.last_received_at`. */
  flushAt: SQL;
  /** How many items this flush received, e.g. the `excluded` rate column. */
  received: SQL;
}): SQL {
  const elapsed = sql`coalesce(extract(epoch from (${flushAt} - ${lastFlushAt})), 0)`;
  return sql`${rate} * least(1, greatest(0, 1 - ${elapsed} / ${sql.raw(String(WINDOW_SECONDS))}::double precision)) + ${received}`;
}
