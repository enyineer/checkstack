/**
 * Everything a stream owns goes with it. No foreign keys (spans are written at a
 * high rate), so writers lock the stream row and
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
import * as schema from "../../schema";
import {
  traceImportantEvents,
  traceOpHourlyBuckets,
  traceOpMinuteBuckets,
  traceServiceOps,
  traceSpans,
  traceStreamActivity,
  traceStreams,
  traceStreamSystemLinks,
  traceSummaries,
} from "../../schema";

/** Every table that holds rows of a stream, each with an index on `streamId`. */
const STREAM_OWNED_TABLES = [
  traceSpans,
  traceSummaries,
  traceServiceOps,
  traceOpMinuteBuckets,
  traceOpHourlyBuckets,
  traceStreamActivity,
  traceImportantEvents,
  traceStreamSystemLinks,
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
    table: traceStreams,
    column: traceStreams.id,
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
    table: traceStreams,
    column: traceStreams.id,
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
      parentTable: traceStreams,
      parentColumn: traceStreams.id,
    });
    if (orphaned.length === 0) continue;
    await db.delete(table).where(inArray(table.streamId, orphaned));
  }
}
