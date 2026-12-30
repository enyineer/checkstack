/**
 * Everything a stream owns goes with it. No foreign keys (the raw store is
 * written at a high rate), so writers lock the stream row and
 * {@link deleteOrphanedStreamData} removes what deletions left behind.
 */

import {
  findOrphanedParentIds,
  lockParentRow,
  writeWhileParentExists,
  type ScopedQueryRunner,
  type SafeDatabase,
  type ScopedTransaction,
} from "@checkstack/backend-api";
import { inArray } from "drizzle-orm";
import * as schema from "../schema";
import {
  logEvents,
  logImportantEvents,
  logPatternBuckets,
  logPatternHourly,
  logPatterns,
  logPatternVariableBuckets,
  logPatternVariableHourly,
  logSeverityBuckets,
  logSeverityHourly,
  logStreamActivity,
  logStreams,
  logStreamSystemLinks,
} from "../schema";

/** Every table that holds rows of a stream, each with an index on `streamId`. */
export const STREAM_OWNED_TABLES = [
  logEvents,
  logPatterns,
  logPatternVariableBuckets,
  logPatternVariableHourly,
  logSeverityBuckets,
  logSeverityHourly,
  logPatternBuckets,
  logPatternHourly,
  logImportantEvents,
  logStreamActivity,
  logStreamSystemLinks,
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
    table: logStreams,
    column: logStreams.id,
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
    table: logStreams,
    column: logStreams.id,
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
      parentTable: logStreams,
      parentColumn: logStreams.id,
    });
    if (orphaned.length === 0) continue;
    await db.delete(table).where(inArray(table.streamId, orphaned));
  }
}
