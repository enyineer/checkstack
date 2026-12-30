/**
 * Everything a stream owns goes with it. No foreign keys (buckets are written at
 * a high rate), so writers lock the stream row and
 * {@link deleteOrphanedStreamData} removes what deletions left behind.
 */

import {
  findOrphanedParentIds,
  lockParentRow,
  writeWhileParentExists,
  type SafeDatabase,
  type ScopedQueryRunner,
  type ScopedTransaction,
} from "@checkstack/backend-api";
import { inArray } from "drizzle-orm";
import * as schema from "../schema";
import {
  metricHourlyBuckets,
  metricImportantEvents,
  metricMinuteBuckets,
  metricNames,
  metricSeries,
  metricStreamActivity,
  metricStreams,
  metricStreamSystemLinks,
} from "../schema";

/** Every table that holds rows of a stream under its `streamId`. */
export const STREAM_OWNED_TABLES = [
  metricSeries,
  metricNames,
  metricImportantEvents,
  metricStreamActivity,
  metricStreamSystemLinks,
] as const;

/** Keep the stream from being deleted until `tx` ends; false when it is gone. */
export function lockStream({
  tx,
  streamId,
}: {
  tx: ScopedTransaction<typeof schema>;
  streamId: string;
}): Promise<boolean> {
  return lockParentRow({
    tx,
    table: metricStreams,
    column: metricStreams.id,
    id: streamId,
  });
}

/** Run `write` only while the stream exists (see {@link lockStream}). */
export function whileStreamExists({
  runner,
  streamId,
  write,
}: {
  runner: ScopedQueryRunner<typeof schema>;
  streamId: string;
  write: (tx: ScopedTransaction<typeof schema>) => Promise<unknown>;
}): Promise<void> {
  return writeWhileParentExists({
    runner,
    table: metricStreams,
    column: metricStreams.id,
    id: streamId,
    write,
  });
}

/** Remove the rows of streams that no longer exist. */
export async function deleteOrphanedStreamData({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): Promise<void> {
  for (const table of STREAM_OWNED_TABLES) {
    const orphaned = await findOrphanedParentIds({
      db,
      table,
      column: table.streamId,
      parentTable: metricStreams,
      parentColumn: metricStreams.id,
    });
    if (orphaned.length === 0) continue;
    // Buckets hang on a series, so they go before it.
    if (table === metricSeries) {
      const series = db
        .select({ id: metricSeries.id })
        .from(metricSeries)
        .where(inArray(metricSeries.streamId, orphaned));
      for (const buckets of [metricMinuteBuckets, metricHourlyBuckets]) {
        await db.delete(buckets).where(inArray(buckets.seriesId, series));
      }
    }
    await db.delete(table).where(inArray(table.streamId, orphaned));
  }
}
