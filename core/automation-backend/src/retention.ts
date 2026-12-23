import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { SafeDatabase, SettingsService } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  runRetentionSettings,
  type RunStatus,
} from "@checkstack/automation-common";
import { automationArtifacts, automationRuns } from "./schema";

/**
 * Run statuses a run never leaves. Only these are ever deleted: a pending,
 * running or waiting run is live state (a wait lock, a resume point) and is
 * kept whatever its age.
 */
export const FINISHED_RUN_STATUSES = [
  "success",
  "failed",
  "cancelled",
  "skipped",
] as const satisfies readonly RunStatus[];

/** Runs deleted per statement, so one purge never holds a huge transaction. */
export const RUN_RETENTION_BATCH_SIZE = 500;

const MS_PER_DAY = 86_400_000;

type RetentionDb = SafeDatabase<{
  automationRuns: typeof automationRuns;
  automationArtifacts: typeof automationArtifacts;
}>;

/**
 * Delete finished runs older than `retentionDays` (by `finished_at`, or
 * `started_at` for a finished run that never recorded one). Steps, artifacts,
 * wait locks and run state go with the run (`ON DELETE CASCADE`).
 *
 * A run is KEPT, whatever its age, while it holds an OPEN artifact that a
 * later run can still read or close:
 *
 *   1. a lifecycle artifact (its type declares `closesWhen`, so it has a
 *      `lifecycle_entity`): it stays until the tracked entity is done (the
 *      incident resolves), however long that takes;
 *   2. the newest open artifact of its type for its KEY in its automation:
 *      what `find_artifact` (key: subject or a template) returns;
 *   3. the newest open artifact for its CONTEXT KEY, per action id or per
 *      type: what `artifacts.<actionId>` seeding and `consumes` read.
 *
 * An open artifact a newer one of the same key superseded, a closed artifact,
 * and an artifact with neither key nor context key hold nothing, so a run
 * that only produced such records ages out normally.
 *
 * Returns the number of runs deleted.
 */
export async function purgeFinishedRuns({
  db,
  retentionDays,
  now = new Date(),
  batchSize = RUN_RETENTION_BATCH_SIZE,
}: {
  db: RetentionDb;
  retentionDays: number;
  now?: Date;
  batchSize?: number;
}): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionDays * MS_PER_DAY);
  const held = alias(automationArtifacts, "held");
  const newer = alias(automationArtifacts, "newer");

  const newerForSameAction = db
    .select({ one: sql`1` })
    .from(newer)
    .where(
      and(
        eq(newer.automationId, held.automationId),
        eq(newer.contextKey, held.contextKey),
        eq(newer.actionId, held.actionId),
        isNull(newer.closedAt),
        gt(newer.createdAt, held.createdAt),
      ),
    );
  const newerOfSameType = db
    .select({ one: sql`1` })
    .from(newer)
    .where(
      and(
        eq(newer.automationId, held.automationId),
        eq(newer.contextKey, held.contextKey),
        eq(newer.artifactType, held.artifactType),
        isNull(newer.closedAt),
        gt(newer.createdAt, held.createdAt),
      ),
    );
  const newerForSameKey = db
    .select({ one: sql`1` })
    .from(newer)
    .where(
      and(
        eq(newer.automationId, held.automationId),
        eq(newer.artifactType, held.artifactType),
        eq(newer.key, held.key),
        isNull(newer.closedAt),
        gt(newer.createdAt, held.createdAt),
      ),
    );
  // The run owns an open artifact a later run still reads or closes.
  const holdsOpenArtifact = db
    .select({ one: sql`1` })
    .from(held)
    .where(
      and(
        eq(held.runId, automationRuns.id),
        isNull(held.closedAt),
        or(
          // 1. tracked by a lifecycle: kept until the entity is done.
          isNotNull(held.lifecycleEntity),
          // 2. the newest open artifact of its type for its key.
          and(isNotNull(held.key), notExists(newerForSameKey)),
          // 3. the newest open artifact for its context key.
          and(
            isNotNull(held.contextKey),
            or(
              and(isNotNull(held.actionId), notExists(newerForSameAction)),
              notExists(newerOfSameType),
            ),
          ),
        ),
      ),
    );

  let total = 0;
  let batch: { id: string }[];
  do {
    batch = await db
      .select({ id: automationRuns.id })
      .from(automationRuns)
      .where(
        and(
          inArray(automationRuns.status, [...FINISHED_RUN_STATUSES]),
          or(
            lt(automationRuns.finishedAt, cutoff),
            and(
              isNull(automationRuns.finishedAt),
              lt(automationRuns.startedAt, cutoff),
            ),
          ),
          notExists(holdsOpenArtifact),
        ),
      )
      .orderBy(asc(automationRuns.startedAt))
      .limit(batchSize);
    if (batch.length > 0) {
      await db.delete(automationRuns).where(
        and(
          inArray(
            automationRuns.id,
            batch.map((row) => row.id),
          ),
          // Re-checked at delete time: a run cannot leave a finished status,
          // but this keeps the statement safe on its own.
          inArray(automationRuns.status, [...FINISHED_RUN_STATUSES]),
        ),
      );
      total += batch.length;
    }
  } while (batch.length === batchSize);
  return total;
}

/**
 * The body of the daily run-retention job: read the settings and purge expired
 * finished runs when retention is enabled. Returns the number of runs deleted.
 */
export async function runRunRetention({
  db,
  settings,
  logger,
  now,
}: {
  db: RetentionDb;
  settings: Pick<SettingsService, "get">;
  logger: Pick<Logger, "info">;
  now?: Date;
}): Promise<number> {
  const { enabled, retentionDays } = await settings.get(runRetentionSettings);
  if (!enabled) return 0;
  const purged = await purgeFinishedRuns({ db, retentionDays, now });
  if (purged > 0) {
    logger.info(
      `run retention deleted ${purged} finished automation run(s) older than ${retentionDays} day(s)`,
    );
  }
  return purged;
}
