import {
  withScopedTransaction,
  type JobDefinition,
  type SafeDatabase,
  type ScopedTransaction,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { retentionJob } from "./jobs";
import * as schema from "./schema";
import { latencySampleCount } from "./aggregation-utils";
import {
  healthCheckRuns,
  systemHealthChecks,
  healthCheckAggregates,
  healthCheckStateTransitions,
  healthCheckAnnouncedStates,
  healthCheckSystemEnvironments,
  DEFAULT_RETENTION_CONFIG,
} from "./schema";
import {
  CONFIG_CHANGE_RETENTION_DAYS,
  pruneConfigChanges,
} from "./config-change-log";
import { eq, and, lt, sql, desc, notExists, notInArray } from "drizzle-orm";
import {
  ASSERTIONS_AGG_KEY,
  mergeAssertionStats,
  readAssertionStats,
  type BucketAssertionStats,
} from "@checkstack/healthcheck-common";

type Db = SafeDatabase<typeof schema>;

interface RetentionJobDeps {
  db: Db;
  logger: Logger;
}

/**
 * The daily retention job, for `env.registerJob`:
 * 1. Aggregates old raw runs into hourly buckets
 * 2. Rolls up old hourly aggregates into daily
 * 3. Deletes expired daily aggregates
 * 4. Does the same for the history of checks that are no longer assigned
 */
export function createRetentionJob({ db }: { db: Db }): JobDefinition {
  return {
    ...retentionJob,
    run: async ({ logger }) => {
      logger.info("Starting health check retention job");
      await runRetentionJob({ db, logger });
      logger.info("Completed health check retention job");
    },
  };
}

/**
 * Main retention job logic
 */
export async function runRetentionJob(deps: RetentionJobDeps) {
  const { db, logger } = deps;

  // Read before the assignments, so a check assigned meanwhile is in both and
  // keeps its own retention.
  const withHistory = await readPairsWithHistory({ db });
  // Get all unique system-config assignments
  const assignments = await db.select().from(systemHealthChecks);

  // State transitions are system-level (not per-config), so prune them
  // once per unique system rather than once per assignment. Use the
  // longest rawRetentionDays among the system's assignments so a single
  // short-retention check can't drop history another check still wants.
  const rawRetentionBySystem = new Map<string, number>();
  for (const assignment of assignments) {
    const days = (
      assignment.retentionConfig ?? DEFAULT_RETENTION_CONFIG
    ).rawRetentionDays;
    const existing = rawRetentionBySystem.get(assignment.systemId);
    if (existing === undefined || days > existing) {
      rawRetentionBySystem.set(assignment.systemId, days);
    }
  }

  // The configuration change log (system hub "recent changes") has one fixed
  // window, independent of the per-assignment run retention.
  try {
    await pruneConfigChanges({
      db,
      olderThan: new Date(
        Date.now() - CONFIG_CHANGE_RETENTION_DAYS * 24 * 60 * 60 * 1000,
      ),
    });
  } catch (error) {
    logger.error("Health check change-log prune failed", { error });
  }

  for (const [systemId, rawRetentionDays] of rawRetentionBySystem) {
    try {
      await pruneStateTransitions({ db, systemId, rawRetentionDays });
    } catch (error) {
      logger.error(`State-transition prune failed for ${systemId}`, { error });
    }
  }

  const assigned = new Set(assignments.map((assignment) => pairKey(assignment)));
  // Runs outlive the assignment (and the system) they were made for, and
  // nothing else ever removes them: they age out by the default retention.
  const unassigned = withHistory
    .filter((pair) => !assigned.has(pairKey(pair)))
    .map((pair) => ({ ...pair, retentionConfig: null }));

  for (const { systemId, configurationId, retentionConfig } of [...assignments, ...unassigned]) {
    const { rawRetentionDays, hourlyRetentionDays, dailyRetentionDays } =
      retentionConfig ?? DEFAULT_RETENTION_CONFIG;
    const pair = { db, systemId, configurationId };

    try {
      // 1. Delete expired raw runs (aggregation now happens in real-time)
      await deleteExpiredRawRuns({ ...pair, rawRetentionDays });

      // 2. Roll up old hourly aggregates into daily
      await rollupHourlyAggregates({ ...pair, hourlyRetentionDays });

      // 3. Delete expired daily aggregates
      await deleteExpiredAggregates({ ...pair, dailyRetentionDays });
    } catch (error) {
      logger.error(`Retention job failed for ${systemId}/${configurationId}`, { error });
    }
  }

  try {
    await pruneSystemsWithoutChecks({ db });
  } catch (error) {
    logger.error("Health check prune of systems without checks failed", { error });
  }
}

type Pair = { systemId: string; configurationId: string };

function pairKey({ systemId, configurationId }: Pair): string {
  return `${configurationId}:${systemId}`;
}

/** Every (system, check) pair that has runs or summaries, assigned or not. */
async function readPairsWithHistory({ db }: { db: Db }): Promise<Pair[]> {
  const [runs, summaries] = await Promise.all(
    [healthCheckRuns, healthCheckAggregates].map((table) =>
      db
        .selectDistinct({ systemId: table.systemId, configurationId: table.configurationId })
        .from(table),
    ),
  );
  return [
    ...new Map([...(runs ?? []), ...(summaries ?? [])].map((pair) => [pairKey(pair), pair])).values(),
  ];
}

/** Remove what is remembered per system once no check is assigned to it. */
async function pruneSystemsWithoutChecks({ db }: { db: Db }): Promise<void> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - DEFAULT_RETENTION_CONFIG.rawRetentionDays);
  for (const [table, changedAt] of [
    [healthCheckStateTransitions, healthCheckStateTransitions.transitionedAt],
    [healthCheckAnnouncedStates, healthCheckAnnouncedStates.announcedAt],
    [healthCheckSystemEnvironments, healthCheckSystemEnvironments.updatedAt],
  ] as const) {
    await db.delete(table).where(
      and(
        lt(changedAt, cutoff),
        notExists(
          db
            .select({ systemId: systemHealthChecks.systemId })
            .from(systemHealthChecks)
            .where(eq(systemHealthChecks.systemId, table.systemId)),
        ),
      ),
    );
  }
}

interface DeleteExpiredRawRunsParams {
  db: Db;
  systemId: string;
  configurationId: string;
  rawRetentionDays: number;
}

/**
 * Deletes raw runs older than retention period.
 * Aggregation now happens in real-time via incrementHourlyAggregate.
 */
async function deleteExpiredRawRuns(params: DeleteExpiredRawRunsParams) {
  const { db, systemId, configurationId, rawRetentionDays } = params;

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - rawRetentionDays);

  // Status-cache note: this delete does NOT invalidate the system-health status
  // cache, and deliberately need not. `evaluateHealthStatus` derives status from
  // the most-recent-N runs (count-based, no time component), and the cutoff is
  // days old, so for any ACTIVELY-running check the deleted rows are already
  // outside the evaluation window — removing them cannot change the current
  // derived status. The only case it could is a check that STOPPED running long
  // enough for its entire history to age past the cutoff; that flip is bounded by
  // the 15s status-cache TTL (an acceptable, rare edge for a stopped check).
  await db
    .delete(healthCheckRuns)
    .where(
      and(
        eq(healthCheckRuns.systemId, systemId),
        eq(healthCheckRuns.configurationId, configurationId),
        lt(healthCheckRuns.timestamp, cutoffDate),
      ),
    );
}

interface PruneStateTransitionsParams {
  db: Db;
  systemId: string;
  rawRetentionDays: number;
}

/**
 * Prune aggregate state-transition rows older than the raw-run retention
 * window, but ALWAYS keep the most recent transition of every environment so
 * "in current status since" never blanks for an active streak.
 */
export async function pruneStateTransitions(
  params: PruneStateTransitionsParams,
): Promise<void> {
  const { db, systemId, rawRetentionDays } = params;

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - rawRetentionDays);

  // The newest row of each environment (and of the env-less runs): "in status
  // since" is asked per environment, however long ago it last changed.
  const newestPerEnvironment = db
    .selectDistinctOn([healthCheckStateTransitions.environmentId], {
      id: healthCheckStateTransitions.id,
    })
    .from(healthCheckStateTransitions)
    .where(eq(healthCheckStateTransitions.systemId, systemId))
    .orderBy(
      healthCheckStateTransitions.environmentId,
      desc(healthCheckStateTransitions.transitionedAt),
      desc(healthCheckStateTransitions.id),
    );

  await db
    .delete(healthCheckStateTransitions)
    .where(
      and(
        eq(healthCheckStateTransitions.systemId, systemId),
        lt(healthCheckStateTransitions.transitionedAt, cutoffDate),
        notInArray(healthCheckStateTransitions.id, newestPerEnvironment),
      ),
    );
}

interface RollupParams {
  db: Db;
  systemId: string;
  configurationId: string;
  hourlyRetentionDays: number;
}

/**
 * The ON CONFLICT target for the daily-aggregate upsert. It MUST list exactly
 * the columns of the `health_check_aggregates_bucket_unique` constraint
 * (configurationId, systemId, environmentId, bucketStart, bucketSize, sourceId)
 * - Postgres rejects an ON CONFLICT whose target does not match a real unique
 * constraint with SQLSTATE 42P10. `retention-rollup.test.ts` asserts this stays
 * in lock-step with the schema so the rollup can never throw 42P10 again.
 */
export const DAILY_AGGREGATE_CONFLICT_TARGET = [
  healthCheckAggregates.configurationId,
  healthCheckAggregates.systemId,
  healthCheckAggregates.environmentId,
  healthCheckAggregates.bucketStart,
  healthCheckAggregates.bucketSize,
  healthCheckAggregates.sourceId,
] as const;

/** The start of a timestamp's UTC day, as the readers of the summaries count days. */
function dayStartOf(date: Date): Date {
  const day = new Date(date);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

/** The subset of an hourly aggregate row the rollup math needs. */
export interface HourlyAggregateRow {
  bucketStart: Date;
  environmentId: string | null;
  sourceId: string | null;
  sourceLabel: string | null;
  runCount: number;
  healthyCount: number;
  degradedCount: number;
  unhealthyCount: number;
  latencySumMs: number | null;
  latencyCount?: number | null;
  avgLatencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  p95LatencyMs: number | null;
  /** Carried for the per-assertion pass/fail counts (additive across hours). */
  aggregatedResult?: Record<string, unknown> | null;
}

/** A computed daily aggregate ready to upsert. */
export interface DailyAggregateValues {
  bucketStart: Date;
  environmentId: string | null;
  sourceId: string | null;
  sourceLabel: string | null;
  runCount: number;
  healthyCount: number;
  degradedCount: number;
  unhealthyCount: number;
  latencySumMs: number | undefined;
  latencyCount: number;
  avgLatencyMs: number | undefined;
  minLatencyMs: number | undefined;
  maxLatencyMs: number | undefined;
  p95LatencyMs: number | undefined;
  /**
   * Summed per-assertion pass/fail counts across the day's hourly buckets.
   * The ONLY part of `aggregatedResult` that survives the daily rollup —
   * assertion counts are purely additive, unlike strategy/collector states.
   */
  assertionStats: BucketAssertionStats | undefined;
}

/**
 * Fold hourly aggregates into daily ones. CRITICAL: rows are grouped by
 * (day, environmentId, sourceId) - the same dimensions as the unique key - so
 * distinct per-environment / per-source series stay separate instead of being
 * collapsed into one `environmentId=null` daily row. Counts sum; latency sum
 * folds (with avg*count fallback); min/max/p95 fold across the group.
 */
export function buildDailyAggregates(
  oldHourly: HourlyAggregateRow[],
): DailyAggregateValues[] {
  const groups = new Map<string, HourlyAggregateRow[]>();

  for (const row of oldHourly) {
    const key = JSON.stringify([
      dayStartOf(row.bucketStart).toISOString(),
      row.environmentId,
      row.sourceId,
    ]);
    const existing = groups.get(key);
    if (existing) {
      existing.push(row);
    } else {
      groups.set(key, [row]);
    }
  }

  const result: DailyAggregateValues[] = [];
  for (const rows of groups.values()) {
    let runCount = 0;
    let healthyCount = 0;
    let degradedCount = 0;
    let unhealthyCount = 0;
    let latencySumMs = 0;
    let latencyCount = 0;
    let assertionStats: BucketAssertionStats | undefined;

    for (const a of rows) {
      runCount += a.runCount;
      healthyCount += a.healthyCount;
      degradedCount += a.degradedCount;
      unhealthyCount += a.unhealthyCount;
      // Use latencySumMs if available, fallback to avg*count approximation.
      const sum =
        a.latencySumMs ?? (a.avgLatencyMs === null ? null : a.avgLatencyMs * a.runCount);
      latencySumMs += sum ?? 0;
      latencyCount += latencySampleCount({
        latencyCount: a.latencyCount,
        latencySumMs: sum,
        runCount: a.runCount,
      });
      assertionStats = mergeAssertionStats({
        a: assertionStats,
        b: readAssertionStats({
          aggregatedResult: a.aggregatedResult ?? undefined,
        }),
      });
    }

    const minValues = rows
      .map((a) => a.minLatencyMs)
      .filter((v): v is number => v !== null);
    const maxValues = rows
      .map((a) => a.maxLatencyMs)
      .filter((v): v is number => v !== null);
    const p95Values = rows
      .map((a) => a.p95LatencyMs)
      .filter((v): v is number => v !== null);

    result.push({
      bucketStart: dayStartOf(rows[0].bucketStart),
      environmentId: rows[0].environmentId,
      sourceId: rows[0].sourceId,
      sourceLabel: rows[0].sourceLabel,
      runCount,
      healthyCount,
      degradedCount,
      unhealthyCount,
      latencySumMs: latencyCount > 0 ? latencySumMs : undefined,
      latencyCount,
      avgLatencyMs:
        latencyCount > 0 ? Math.round(latencySumMs / latencyCount) : undefined,
      minLatencyMs: minValues.length > 0 ? Math.min(...minValues) : undefined,
      maxLatencyMs: maxValues.length > 0 ? Math.max(...maxValues) : undefined,
      // Use max of hourly p95s as an upper-bound approximation.
      p95LatencyMs: p95Values.length > 0 ? Math.max(...p95Values) : undefined,
      assertionStats,
    });
  }

  return result;
}

/**
 * Rolls up hourly aggregates older than retention period into daily buckets
 */
async function rollupHourlyAggregates(params: RollupParams) {
  const { db, systemId, configurationId, hourlyRetentionDays } = params;

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - hourlyRetentionDays);
  cutoffDate.setUTCHours(0, 0, 0, 0); // Round to day

  await withScopedTransaction({
    db,
    run: (tx) => foldIntoDaily({ db: tx, systemId, configurationId, cutoffDate }),
  });
}

/**
 * The hourly rows are taken out and added to their day in ONE transaction: an
 * interruption leaves both untouched, so no hour is ever counted twice.
 */
async function foldIntoDaily({
  db,
  systemId,
  configurationId,
  cutoffDate,
}: {
  db: ScopedTransaction<typeof schema>;
  systemId: string;
  configurationId: string;
  cutoffDate: Date;
}) {
  const oldHourly = await db
    .delete(healthCheckAggregates)
    .where(
      and(
        eq(healthCheckAggregates.systemId, systemId),
        eq(healthCheckAggregates.configurationId, configurationId),
        eq(healthCheckAggregates.bucketSize, "hourly"),
        lt(healthCheckAggregates.bucketStart, cutoffDate),
      ),
    )
    .returning();

  if (oldHourly.length === 0) return;

  // Fold into daily aggregates, preserving (day, environmentId, sourceId) series.
  for (const daily of buildDailyAggregates(oldHourly)) {
    const newLatencySum = daily.latencySumMs;
    const storedLatencyCount = sql`coalesce(${healthCheckAggregates.latencyCount}, case when ${healthCheckAggregates.latencySumMs} is null then 0 else ${healthCheckAggregates.runCount} end)`;

    // Assertion pass/fail counts are the ONLY aggregatedResult content that
    // survives the daily rollup (strategy/collector states cannot combine
    // across hours). The conflict path merges in JS by pre-reading the
    // existing daily row — safe because retention runs in a single work-queue
    // consumer group, so there is no concurrent writer for this tuple.
    let dailyAggregatedResult: Record<string, unknown> | undefined;
    if (daily.assertionStats !== undefined) {
      const [existingDaily] = await db
        .select({ aggregatedResult: healthCheckAggregates.aggregatedResult })
        .from(healthCheckAggregates)
        .where(
          and(
            eq(healthCheckAggregates.systemId, systemId),
            eq(healthCheckAggregates.configurationId, configurationId),
            eq(healthCheckAggregates.bucketSize, "daily"),
            eq(healthCheckAggregates.bucketStart, daily.bucketStart),
            daily.environmentId === null
              ? sql`${healthCheckAggregates.environmentId} IS NULL`
              : eq(healthCheckAggregates.environmentId, daily.environmentId),
            daily.sourceId === null
              ? sql`${healthCheckAggregates.sourceId} IS NULL`
              : eq(healthCheckAggregates.sourceId, daily.sourceId),
          ),
        );
      const mergedStats = mergeAssertionStats({
        a: readAssertionStats({
          aggregatedResult: existingDaily?.aggregatedResult ?? undefined,
        }),
        b: daily.assertionStats,
      });
      if (mergedStats !== undefined) {
        dailyAggregatedResult = { [ASSERTIONS_AGG_KEY]: mergedStats };
      }
    }

    // Upsert the daily aggregate. A row may already exist for this
    // (configurationId, systemId, environmentId, day, daily, sourceId) tuple if
    // a prior rollup ran and then late-arriving hourly buckets (e.g. from a
    // satellite that was offline) were rolled up afterwards. Merge in that case
    // rather than crashing — sums add, min/max/p95 fold.
    await db
      .insert(healthCheckAggregates)
      .values({
        configurationId,
        systemId,
        environmentId: daily.environmentId,
        sourceId: daily.sourceId,
        sourceLabel: daily.sourceLabel,
        bucketStart: daily.bucketStart,
        bucketSize: "daily",
        runCount: daily.runCount,
        healthyCount: daily.healthyCount,
        degradedCount: daily.degradedCount,
        unhealthyCount: daily.unhealthyCount,
        latencySumMs: newLatencySum,
        latencyCount: daily.latencyCount,
        avgLatencyMs: daily.avgLatencyMs,
        minLatencyMs: daily.minLatencyMs,
        maxLatencyMs: daily.maxLatencyMs,
        p95LatencyMs: daily.p95LatencyMs,
        // Only the additive assertion counts survive across hours.
        aggregatedResult: dailyAggregatedResult,
      })
      .onConflictDoUpdate({
        target: [...DAILY_AGGREGATE_CONFLICT_TARGET],
        set: {
          runCount: sql`${healthCheckAggregates.runCount} + ${daily.runCount}`,
          healthyCount: sql`${healthCheckAggregates.healthyCount} + ${daily.healthyCount}`,
          degradedCount: sql`${healthCheckAggregates.degradedCount} + ${daily.degradedCount}`,
          unhealthyCount: sql`${healthCheckAggregates.unhealthyCount} + ${daily.unhealthyCount}`,
          latencySumMs:
            newLatencySum === undefined
              ? sql`${healthCheckAggregates.latencySumMs}`
              : sql`COALESCE(${healthCheckAggregates.latencySumMs}, 0) + ${newLatencySum}`,
          latencyCount: sql`${storedLatencyCount} + ${daily.latencyCount}`,
          avgLatencyMs:
            newLatencySum === undefined
              ? sql`${healthCheckAggregates.avgLatencyMs}`
              : sql`round((COALESCE(${healthCheckAggregates.latencySumMs}, 0) + ${newLatencySum})::numeric / (${storedLatencyCount} + ${daily.latencyCount}))`,
          minLatencyMs:
            daily.minLatencyMs === undefined
              ? sql`${healthCheckAggregates.minLatencyMs}`
              : sql`LEAST(COALESCE(${healthCheckAggregates.minLatencyMs}, ${daily.minLatencyMs}), ${daily.minLatencyMs})`,
          maxLatencyMs:
            daily.maxLatencyMs === undefined
              ? sql`${healthCheckAggregates.maxLatencyMs}`
              : sql`GREATEST(COALESCE(${healthCheckAggregates.maxLatencyMs}, ${daily.maxLatencyMs}), ${daily.maxLatencyMs})`,
          p95LatencyMs:
            daily.p95LatencyMs === undefined
              ? sql`${healthCheckAggregates.p95LatencyMs}`
              : sql`GREATEST(COALESCE(${healthCheckAggregates.p95LatencyMs}, ${daily.p95LatencyMs}), ${daily.p95LatencyMs})`,
          // JS-merged above (existing row's counts + this rollup's counts).
          ...(dailyAggregatedResult === undefined
            ? {}
            : { aggregatedResult: dailyAggregatedResult }),
        },
      });
  }
}

interface DeleteExpiredParams {
  db: Db;
  systemId: string;
  configurationId: string;
  dailyRetentionDays: number;
}

/**
 * Deletes daily aggregates older than retention period
 */
async function deleteExpiredAggregates(params: DeleteExpiredParams) {
  const { db, systemId, configurationId, dailyRetentionDays } = params;

  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - dailyRetentionDays);

  await db
    .delete(healthCheckAggregates)
    .where(
      and(
        eq(healthCheckAggregates.systemId, systemId),
        eq(healthCheckAggregates.configurationId, configurationId),
        eq(healthCheckAggregates.bucketSize, "daily"),
        lt(healthCheckAggregates.bucketStart, cutoffDate),
      ),
    );
}
