/**
 * The `logstream-maintenance` recurring jobs: silence detection (minutely),
 * minute->hourly rollup (hourly), and retention cleanup (daily). Their
 * persisted names live in `../jobs.ts`.
 */

import type { JobDefinition, SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { LogStreamConfigSchema } from "@checkstack/logstream-common";
import * as schema from "../schema";
import { logStreams } from "../schema";
import type { Storage } from "../storage";
import {
  rollupVariableBuckets,
  deleteExpiredVariableHourly,
} from "../storage";
import type { ImportantEventRecorder } from "../events/recorder";
import {
  cleanupMaintenanceJob,
  rollupMaintenanceJob,
  silenceMaintenanceJob,
} from "../jobs";
import { runSilenceDetection } from "./silence";
import type { ResolveReferencedPatternIds } from "./pattern-references";
import {
  rollupSeverityBuckets,
  rollupPatternBuckets,
  deleteExpiredEvents,
  deleteExpiredHourly,
  deleteExpiredImportantEvents,
  deleteStalePatterns,
  computeRetentionCutoffs,
} from "./retention";
import { deleteOrphanedStreamData } from "../storage/ownership";

type Db = SafeDatabase<typeof schema>;

/** Load every stream with its (defaulted) storage policy. */
async function loadStreamPolicies(db: Db) {
  const rows = await db
    .select({ id: logStreams.id, config: logStreams.config })
    .from(logStreams);
  return rows.map((row) => ({
    streamId: row.id,
    config: LogStreamConfigSchema.parse(row.config ?? {}),
  }));
}

/** Hourly: fold minute buckets past their retention into hourly buckets. */
export async function runRollupPass({
  db,
  logger,
  now = new Date(),
}: {
  db: Db;
  logger: Logger;
  now?: Date;
}): Promise<void> {
  for (const { streamId, config } of await loadStreamPolicies(db)) {
    const { minuteCutoff } = computeRetentionCutoffs({ config, now });
    try {
      await rollupSeverityBuckets({ db, streamId, minuteCutoff });
      await rollupPatternBuckets({ db, streamId, minuteCutoff });
      await rollupVariableBuckets({ db, streamId, minuteCutoff });
    } catch (error) {
      logger.error(
        `logstream rollup failed for stream ${streamId}: ${String(error)}`,
      );
    }
  }
}

/** Daily: delete expired raw events, hourly buckets, events, stale patterns. */
export async function runCleanupPass({
  db,
  logger,
  getReferencedPatternIds,
  now = new Date(),
}: {
  db: Db;
  logger: Logger;
  /**
   * Resolve the pattern ids a stream's health checks reference, so a quiet but
   * still-referenced pattern is spared. When the resolver THROWS for a stream,
   * the stale-pattern delete for that stream is SKIPPED this run (never crash,
   * and never risk deleting a pattern we could not prove is unreferenced); the
   * other cleanup steps still run. Omitted => no referenced protection (only
   * user-origin patterns are spared).
   */
  getReferencedPatternIds?: ResolveReferencedPatternIds;
  now?: Date;
}): Promise<void> {
  await deleteOrphanedStreamData({ db });
  for (const { streamId, config } of await loadStreamPolicies(db)) {
    const cutoffs = computeRetentionCutoffs({ config, now });
    try {
      await deleteExpiredEvents({ db, streamId, cutoff: cutoffs.rawCutoff });
      await deleteExpiredHourly({
        db,
        streamId,
        hourlyCutoff: cutoffs.hourlyCutoff,
      });
      await deleteExpiredVariableHourly({
        db,
        streamId,
        hourlyCutoff: cutoffs.hourlyCutoff,
      });
      await deleteExpiredImportantEvents({
        db,
        streamId,
        hourlyCutoff: cutoffs.hourlyCutoff,
      });

      // Resolve the referenced set BEFORE deleting; a resolver failure means we
      // cannot prove which patterns are safe to drop, so skip the stale-pattern
      // sweep for this stream this run (it retries next cleanup).
      let protectedPatternIds: readonly string[] | undefined = [];
      if (getReferencedPatternIds) {
        try {
          protectedPatternIds = await getReferencedPatternIds(streamId);
        } catch (error) {
          logger.warn(
            `logstream cleanup: could not resolve referenced patterns for stream ${streamId}, skipping stale-pattern delete this run: ${String(error)}`,
          );
          protectedPatternIds = undefined;
        }
      }
      if (protectedPatternIds !== undefined) {
        await deleteStalePatterns({
          db,
          streamId,
          hourlyCutoff: cutoffs.hourlyCutoff,
          protectedPatternIds,
        });
      }
    } catch (error) {
      logger.error(
        `logstream cleanup failed for stream ${streamId}: ${String(error)}`,
      );
    }
  }
}

/**
 * The logstream maintenance jobs, for `env.registerJob`. All state lives in the
 * DB, so whichever pod claims a job can run it.
 */
export function createMaintenanceJobs({
  db,
  storage,
  recorder,
  getReferencedPatternIds,
}: {
  db: Db;
  storage: Storage;
  recorder: ImportantEventRecorder;
  /** Referenced-pattern resolver forwarded to the daily cleanup pass. */
  getReferencedPatternIds?: ResolveReferencedPatternIds;
}): JobDefinition[] {
  return [
    {
      ...silenceMaintenanceJob,
      run: ({ logger }) =>
        runSilenceDetection({ db, storage, recorder, logger }),
    },
    {
      ...rollupMaintenanceJob,
      run: ({ logger }) => runRollupPass({ db, logger }),
    },
    {
      ...cleanupMaintenanceJob,
      run: ({ logger }) =>
        runCleanupPass({ db, logger, getReferencedPatternIds }),
    },
  ];
}
