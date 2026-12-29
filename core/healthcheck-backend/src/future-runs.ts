import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { healthCheckRuns } from "./schema";
import * as schema from "./schema";

/** Clock difference between the database and a pod that is not a wrong time. */
const CLOCK_TOLERANCE_MS = 60_000;

/**
 * Move the stored runs of one slice that lie in the future to just before now,
 * keeping their order.
 *
 * Runs used to be stamped in the database's own time zone, so on a database
 * east of UTC the newest ones carry a time up to that offset ahead. Status is
 * read from the newest runs: for hours after an upgrade those old runs would
 * outrank, or alternate with, every new result and hide an outage. The first
 * new run of the slice puts them where they belong in the order. Their exact
 * time is lost with it (the offset they were stored with is not recorded).
 */
export async function settleFutureRuns({
  db,
  configurationId,
  systemId,
  environmentId,
  now = new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  configurationId: string;
  systemId: string;
  environmentId: string | null;
  now?: Date;
}): Promise<void> {
  const inFuture = and(
    eq(healthCheckRuns.systemId, systemId),
    eq(healthCheckRuns.configurationId, configurationId),
    environmentId === null
      ? isNull(healthCheckRuns.environmentId)
      : eq(healthCheckRuns.environmentId, environmentId),
    gt(healthCheckRuns.timestamp, new Date(now.getTime() + CLOCK_TOLERANCE_MS)),
  );
  // Dates in raw SQL go through the column's type, never through the session's
  // time zone. A thousandth of the distance to the latest of them keeps their
  // order and puts a whole day of them within a minute and a half.
  const before = sql`${sql.param(now, healthCheckRuns.timestamp)}::timestamp - interval '1 millisecond'`;
  const latest = sql`(select max(${healthCheckRuns.timestamp}) from ${healthCheckRuns} where ${inFuture})`;
  await db
    .update(healthCheckRuns)
    .set({ timestamp: sql`${before} - (${latest} - ${healthCheckRuns.timestamp}) / 1000` })
    .where(inFuture);
}
