/**
 * The `metricstream-maintenance` recurring jobs: silence detection (minutely),
 * minute->hourly rollup (hourly), and retention cleanup (daily). Their
 * persisted names live in `../jobs.ts`.
 */

import type { JobDefinition, SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { MetricStreamConfigSchema } from "@checkstack/metricstream-common";
import * as schema from "../schema";
import { metricStreams } from "../schema";
import type { ImportantEventRecorder } from "../events/recorder";
import type { GetReferencedMetricNames } from "./metric-references";
import {
  cleanupMaintenanceJob,
  rollupMaintenanceJob,
  silenceMaintenanceJob,
} from "../jobs";
import {
  computeRetentionCutoffs,
  rollupStreamMinuteBuckets,
  deleteExpiredStreamHourly,
  deleteExpiredImportantEvents,
  expireSeries,
  cleanupNames,
} from "./retention";
import { deleteOrphanedStreamData } from "../storage/ownership";
import { runSilenceDetection } from "./silence";

type Db = SafeDatabase<typeof schema>;

/** Load every stream with its (defaulted) storage policy. */
async function loadStreamPolicies(db: Db) {
  const rows = await db
    .select({ id: metricStreams.id, config: metricStreams.config })
    .from(metricStreams);
  return rows.map((row) => ({
    streamId: row.id,
    config: MetricStreamConfigSchema.parse(row.config ?? {}),
  }));
}

/** Hourly: fold each stream's minute buckets past its retention into hourly. */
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
      await rollupStreamMinuteBuckets({ db, streamId, minuteCutoff });
    } catch (error) {
      logger.error(
        `metricstream rollup failed for stream ${streamId}: ${String(error)}`,
      );
    }
  }
}

/**
 * Daily: delete expired hourly buckets + events, then sweep series/name registry
 * rows whose data has aged out and that no health check references.
 *
 * When the referenced-name resolver THROWS for a stream, the series/name sweep
 * for that stream is SKIPPED this run (never risk deleting a name we cannot
 * prove is unreferenced); the hourly + event deletes still run. It retries next
 * cleanup.
 */
export async function runCleanupPass({
  db,
  logger,
  getReferencedMetricNames,
  now = new Date(),
}: {
  db: Db;
  logger: Logger;
  getReferencedMetricNames: GetReferencedMetricNames;
  now?: Date;
}): Promise<void> {
  await deleteOrphanedStreamData({ db });
  for (const { streamId, config } of await loadStreamPolicies(db)) {
    const cutoffs = computeRetentionCutoffs({ config, now });
    try {
      await deleteExpiredStreamHourly({
        db,
        streamId,
        hourlyCutoff: cutoffs.hourlyCutoff,
      });
      await deleteExpiredImportantEvents({
        db,
        streamId,
        hourlyCutoff: cutoffs.hourlyCutoff,
      });

      let referencedNames: Set<string> | undefined;
      try {
        referencedNames = await getReferencedMetricNames({ streamId });
      } catch (error) {
        logger.warn(
          `metricstream cleanup: could not resolve referenced metric names for stream ${streamId}, skipping series/name sweep this run: ${String(error)}`,
        );
        referencedNames = undefined;
      }
      if (referencedNames !== undefined) {
        await expireSeries({
          db,
          streamId,
          cutoff: cutoffs.hourlyCutoff,
          referencedNames,
        });
        await cleanupNames({ db, streamId, referencedNames });
      }
    } catch (error) {
      logger.error(
        `metricstream cleanup failed for stream ${streamId}: ${String(error)}`,
      );
    }
  }
}

/**
 * The metricstream maintenance jobs, for `env.registerJob`.
 *
 * `recorder` is OPTIONAL: when provided, silence events fire the
 * METRICSTREAM_IMPORTANT_EVENT signal for live viewers; when absent, they are
 * inserted directly (the timeline still updates on the next poll).
 */
export function createMaintenanceJobs({
  db,
  getReferencedMetricNames,
  recorder,
}: {
  db: Db;
  getReferencedMetricNames: GetReferencedMetricNames;
  recorder?: ImportantEventRecorder;
}): JobDefinition[] {
  return [
    {
      ...silenceMaintenanceJob,
      run: ({ logger }) => runSilenceDetection({ db, recorder, logger }),
    },
    {
      ...rollupMaintenanceJob,
      run: ({ logger }) => runRollupPass({ db, logger }),
    },
    {
      ...cleanupMaintenanceJob,
      run: ({ logger }) =>
        runCleanupPass({ db, logger, getReferencedMetricNames }),
    },
  ];
}
