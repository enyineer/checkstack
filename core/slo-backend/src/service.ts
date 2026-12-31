import { eq, and, exists, gt, inArray, isNull, desc, gte, lte, or, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { withScopedTransaction } from "@checkstack/backend-api";
import * as schema from "./schema";
import { notifyLinksChanged } from "./links-changed";
import { notifyObjectiveDeleted } from "./objective-deleted";
import {
  aggregateWindowedDowntime,
  type MaintenanceWindowInput,
} from "./downtime-window";
import {
  sloObjectives,
  sloDowntimeEvents,
  sloDailySnapshots,
  sloStreaks,
  sloAchievements,
  sloBudgetEvaluations,
} from "./schema";
import type {
  CreateSloObjectiveInput,
  UpdateSloObjectiveInput,
  SloObjective,
  SloDowntimeEvent,
  SloDailySnapshot,
  SloStreak,
  SloAchievement,
  AttributionType,
  DowntimeSource,
} from "@checkstack/slo-common";

type Db = SafeDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Runs as the LAST statement of a write's OWN transaction, on that
 * transaction's handle: the caller records its outbox event (`core.resource.*`)
 * through `tx`, so the event commits or rolls back WITH the write.
 */
export type InWriteTransaction<Args extends object = object> = (
  args: { tx: Tx } & Args,
) => Promise<void>;

function generateId(): string {
  return crypto.randomUUID();
}

export class SloService {
  constructor(private db: Db) {}

  // ===========================================================================
  // OBJECTIVES CRUD
  // ===========================================================================

  async listObjectives(): Promise<SloObjective[]> {
    const rows = await this.db.select().from(sloObjectives);
    return rows.map((row) => mapObjectiveRow(row));
  }

  async getObjective({
    id,
  }: {
    id: string;
  }): Promise<SloObjective | undefined> {
    const [row] = await this.db
      .select()
      .from(sloObjectives)
      .where(eq(sloObjectives.id, id));
    return row ? mapObjectiveRow(row) : undefined;
  }

  async getObjectivesForSystem({
    systemId,
  }: {
    systemId: string;
  }): Promise<SloObjective[]> {
    const rows = await this.db
      .select()
      .from(sloObjectives)
      .where(eq(sloObjectives.systemId, systemId));
    return rows.map((row) => mapObjectiveRow(row));
  }

  /** Objectives of a system that measure only this one check. */
  async getObjectivesForCheck({
    systemId,
    configurationId,
  }: {
    systemId: string;
    configurationId: string;
  }): Promise<SloObjective[]> {
    const rows = await this.db
      .select()
      .from(sloObjectives)
      .where(
        and(
          eq(sloObjectives.systemId, systemId),
          eq(sloObjectives.healthCheckConfigurationId, configurationId),
        ),
      );
    return rows.map((row) => mapObjectiveRow(row));
  }

  async createObjective({
    input,
    inTransaction,
  }: {
    input: CreateSloObjectiveInput;
    inTransaction?: InWriteTransaction<{ id: string }>;
  }): Promise<SloObjective> {
    const id = generateId();
    const now = new Date();

    // Atomic: the objective row and its 1:1 streak row must commit together.
    // Without the transaction a failure on the streak insert left a committed
    // objective with no streak (and the client saw an error for a write that
    // partially succeeded).
    await this.db.transaction(async (tx) => {
      await tx.insert(sloObjectives).values({
        id,
        systemId: input.systemId,

        healthCheckConfigurationId: input.healthCheckConfigurationId ?? null,
        target: input.target,
        windowDays: input.windowDays,
        dependencyExclusion: input.dependencyExclusion ?? "strict",
        excludedDependencyIds: input.excludedDependencyIds ?? [],
        excludeMaintenanceWindows: input.excludeMaintenanceWindows ?? false,
        burnRateWarningPercent: input.burnRateThresholds?.warningPercent ?? 50,
        burnRateCriticalPercent: input.burnRateThresholds?.criticalPercent ?? 80,
        burnRateFastBurnMultiplier:
          input.burnRateThresholds?.fastBurnMultiplier ?? 5,
        createdAt: now,
        updatedAt: now,
      });

      // Create initial streak record
      await tx.insert(sloStreaks).values({
        objectiveId: id,
        systemId: input.systemId,
        currentStreak: 0,
        bestStreak: 0,
      });

      await inTransaction?.({ tx, id });
    });

    await notifyLinksChanged();
    return (await this.getObjective({ id }))!;
  }

  async updateObjective({
    input,
    healthCheckConfigurationId,
    inTransaction,
  }: {
    input: UpdateSloObjectiveInput;
    /** Measure this check from now on. Not part of the API's update input. */
    healthCheckConfigurationId?: string;
    inTransaction?: InWriteTransaction<{ objective: SloObjective }>;
  }): Promise<SloObjective | undefined> {
    // Batched: the existence check, the update, and the reload of the fresh
    // row run under one SET LOCAL search_path. `.returning()` folds the reload
    // into the UPDATE, so this is a single transaction (one SELECT + one
    // UPDATE ... RETURNING) instead of three standalone scoped queries.
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const [existing] = await tx
          .select()
          .from(sloObjectives)
          .where(eq(sloObjectives.id, input.id));

        if (!existing) return;

        const updateData: Partial<typeof sloObjectives.$inferInsert> = {
          updatedAt: new Date(),
        };
        if (healthCheckConfigurationId !== undefined)
          updateData.healthCheckConfigurationId = healthCheckConfigurationId;
        if (input.target !== undefined) updateData.target = input.target;
        if (input.windowDays !== undefined)
          updateData.windowDays = input.windowDays;
        if (input.dependencyExclusion !== undefined)
          updateData.dependencyExclusion = input.dependencyExclusion;
        if (input.excludedDependencyIds !== undefined)
          updateData.excludedDependencyIds = input.excludedDependencyIds;
        if (input.excludeMaintenanceWindows !== undefined)
          updateData.excludeMaintenanceWindows =
            input.excludeMaintenanceWindows;
        // An omitted threshold is `undefined` here, which leaves its column alone.
        if (input.burnRateThresholds !== undefined) {
          updateData.burnRateWarningPercent =
            input.burnRateThresholds.warningPercent;
          updateData.burnRateCriticalPercent =
            input.burnRateThresholds.criticalPercent;
          updateData.burnRateFastBurnMultiplier =
            input.burnRateThresholds.fastBurnMultiplier;
        }

        const [updated] = await tx
          .update(sloObjectives)
          .set(updateData)
          .where(eq(sloObjectives.id, input.id))
          .returning();

        const objective = mapObjectiveRow(updated);
        await inTransaction?.({ tx, objective });
        return objective;
      },
    });
  }

  async deleteObjective({
    id,
    inTransaction,
  }: {
    id: string;
    inTransaction?: InWriteTransaction;
  }): Promise<boolean> {
    const [existing] = await this.db
      .select()
      .from(sloObjectives)
      .where(eq(sloObjectives.id, id));

    if (!existing) return false;

    // Cascade delete handles downtime events, snapshots, streaks
    await this.db.transaction(async (tx) => {
      await tx.delete(sloObjectives).where(eq(sloObjectives.id, id));
      await inTransaction?.({ tx });
    });
    await notifyLinksChanged();
    await notifyObjectiveDeleted({ objectiveId: id });
    return true;
  }

  /** Delete every objective of a system; returns the ids that were deleted. */
  async deleteObjectivesForSystem({
    systemId,
    inTransaction,
  }: {
    systemId: string;
    inTransaction?: InWriteTransaction<{ ids: string[] }>;
  }): Promise<string[]> {
    const ids = await this.db.transaction(async (tx) => {
      const removed = await tx
        .delete(sloObjectives)
        .where(eq(sloObjectives.systemId, systemId))
        .returning({ id: sloObjectives.id });
      const deletedIds = removed.map((row) => row.id);
      await inTransaction?.({ tx, ids: deletedIds });
      return deletedIds;
    });
    await notifyLinksChanged();
    return ids;
  }

  /**
   * The system of each of these objectives (ONE set-based query): the
   * `parentsOf` half of the team-access inheritance edge. An objective has
   * exactly one system, so "any" and "every" linked system coincide.
   */
  async listSystemIdsByObjective(
    objectiveIds: string[],
  ): Promise<Map<string, string[]>> {
    const byObjective = new Map<string, string[]>();
    if (objectiveIds.length === 0) return byObjective;
    const rows = await this.db
      .select({ id: sloObjectives.id, systemId: sloObjectives.systemId })
      .from(sloObjectives)
      .where(inArray(sloObjectives.id, [...new Set(objectiveIds)]));
    for (const r of rows) byObjective.set(r.id, [r.systemId]);
    return byObjective;
  }

  /**
   * The objectives of each of these systems (ONE set-based query): the
   * `childrenOf` half of the team-access inheritance edge. Systems with no
   * objective are absent from the map.
   */
  async listObjectiveIdsBySystems(
    systemIds: string[],
  ): Promise<Map<string, string[]>> {
    const bySystem = new Map<string, string[]>();
    if (systemIds.length === 0) return bySystem;
    const rows = await this.db
      .select({ id: sloObjectives.id, systemId: sloObjectives.systemId })
      .from(sloObjectives)
      .where(inArray(sloObjectives.systemId, [...new Set(systemIds)]));
    for (const r of rows) {
      const list = bySystem.get(r.systemId);
      if (list) list.push(r.id);
      else bySystem.set(r.systemId, [r.id]);
    }
    return bySystem;
  }

  // ===========================================================================
  // PUBLISHED BUDGET (the `slo` entity's budgetRemainingPercent)
  // ===========================================================================

  /** The last published budget of each objective; unpublished ones are absent. */
  async getBudgetEvaluations(
    objectiveIds: ReadonlyArray<string>,
  ): Promise<Map<string, { budgetRemainingPercent: number; evaluatedAt: Date }>> {
    const out = new Map<
      string,
      { budgetRemainingPercent: number; evaluatedAt: Date }
    >();
    if (objectiveIds.length === 0) return out;
    const rows = await this.db
      .select()
      .from(sloBudgetEvaluations)
      .where(inArray(sloBudgetEvaluations.objectiveId, [...new Set(objectiveIds)]));
    for (const row of rows) {
      out.set(row.objectiveId, {
        budgetRemainingPercent: row.budgetRemainingPercent,
        evaluatedAt: row.evaluatedAt,
      });
    }
    return out;
  }

  /**
   * Publish an evaluated budget. A write never replaces a NEWER evaluation, so
   * two evaluations that finish out of order cannot move the budget backwards
   * in time.
   */
  async publishBudgetEvaluation({
    objectiveId,
    budgetRemainingPercent,
    evaluatedAt,
  }: {
    objectiveId: string;
    budgetRemainingPercent: number;
    evaluatedAt: Date;
  }): Promise<void> {
    await this.db
      .insert(sloBudgetEvaluations)
      .values({ objectiveId, budgetRemainingPercent, evaluatedAt })
      .onConflictDoUpdate({
        target: sloBudgetEvaluations.objectiveId,
        set: { budgetRemainingPercent, evaluatedAt },
        setWhere: lte(sloBudgetEvaluations.evaluatedAt, evaluatedAt),
      });
  }

  /** Objectives whose last published budget says "nothing left". */
  async listExhaustedObjectiveIds(): Promise<string[]> {
    const rows = await this.db
      .select({ objectiveId: sloBudgetEvaluations.objectiveId })
      .from(sloBudgetEvaluations)
      .where(lte(sloBudgetEvaluations.budgetRemainingPercent, 0));
    return rows.map((row) => row.objectiveId);
  }

  /** Objectives with at least one open downtime event (budget is falling). */
  async listObjectiveIdsWithOpenDowntime(): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ objectiveId: sloDowntimeEvents.objectiveId })
      .from(sloDowntimeEvents)
      .where(isNull(sloDowntimeEvents.endTime));
    return rows.map((row) => row.objectiveId);
  }

  /**
   * Objectives with an open downtime that `upstreamSystemId` may explain: their
   * system is one of `downstreamSystemIds`, or they list it as a dependency
   * that never counts.
   */
  async listObjectivesWithOpenDowntimeAffectedBy({
    upstreamSystemId,
    downstreamSystemIds,
  }: {
    upstreamSystemId: string;
    downstreamSystemIds: string[];
  }): Promise<SloObjective[]> {
    const rows = await this.db
      .select()
      .from(sloObjectives)
      .where(
        and(
          exists(
            this.db
              .select({ id: sloDowntimeEvents.id })
              .from(sloDowntimeEvents)
              .where(
                and(
                  eq(sloDowntimeEvents.objectiveId, sloObjectives.id),
                  isNull(sloDowntimeEvents.endTime),
                ),
              ),
          ),
          or(
            inArray(sloObjectives.systemId, downstreamSystemIds),
            sql`${sloObjectives.excludedDependencyIds}::jsonb @> ${JSON.stringify([upstreamSystemId])}::jsonb`,
          ),
        ),
      );
    return rows.map((row) => mapObjectiveRow(row));
  }

  // ===========================================================================
  // DOWNTIME EVENTS
  // ===========================================================================

  async openDowntimeEvent({
    objectiveId,
    systemId,
    startTime,
    attributionType,
    upstreamSystemId,
    upstreamSystemName,
    source,
  }: {
    objectiveId: string;
    systemId: string;
    /** When the outage began. Defaults to now. */
    startTime?: Date;
    attributionType: AttributionType;
    upstreamSystemId?: string;
    upstreamSystemName?: string;
    /**
     * Cause of the downtime. Defaults to "healthcheck" (the legacy/probe cause)
     * so existing callers are unchanged; the incident channel passes "incident".
     */
    source?: DowntimeSource;
  }): Promise<SloDowntimeEvent> {
    const id = generateId();

    // `.returning()` yields the inserted row directly, so the former
    // insert-then-reload pair collapses to a single INSERT ... RETURNING.
    const [event] = await this.db
      .insert(sloDowntimeEvents)
      .values({
        id,
        objectiveId,
        systemId,
        startTime: startTime ?? new Date(),
        attributionType,

        upstreamSystemId: upstreamSystemId ?? null,

        upstreamSystemName: upstreamSystemName ?? null,

        source: source ?? "healthcheck",
      })
      .returning();

    return mapDowntimeEventRow(event);
  }

  /**
   * Close an open downtime event. Undefined when it is gone or already closed:
   * several workers may close the same event, and the first one wins.
   */
  async closeDowntimeEvent({
    id,
    endTime,
  }: {
    id: string;
    /**
     * Explicit close timestamp. Defaults to now (the normal recovery-edge
     * close). Pass the ACTUAL recovery time when reconciling a missed-recovery
     * orphan, so the genuine downtime is preserved instead of lost. Clamped to
     * be >= the event's `startTime` so a bad input can never write negative
     * duration.
     */
    endTime?: Date;
  }): Promise<SloDowntimeEvent | undefined> {
    // Batched: the load, the update, and the reload of the closed row run
    // under one SET LOCAL search_path. `.returning()` folds the reload into
    // the UPDATE, so this is one transaction (a SELECT + an UPDATE ...
    // RETURNING) instead of three standalone scoped queries.
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const [event] = await tx
          .select()
          .from(sloDowntimeEvents)
          .where(eq(sloDowntimeEvents.id, id));

        if (!event || event.endTime) return;

        const requestedEnd = endTime ?? new Date();
        const end =
          requestedEnd.getTime() < event.startTime.getTime()
            ? event.startTime
            : requestedEnd;
        const durationSeconds =
          (end.getTime() - event.startTime.getTime()) / 1000;

        const [updated] = await tx
          .update(sloDowntimeEvents)
          .set({ endTime: end, durationSeconds })
          .where(eq(sloDowntimeEvents.id, id))
          .returning();

        return mapDowntimeEventRow(updated);
      },
    });
  }

  /**
   * Whether a downtime at `at` is already recorded: an event is still open, or
   * a closed one covers that moment (the same change delivered twice).
   */
  async hasDowntimeAt({
    objectiveId,
    at,
  }: {
    objectiveId: string;
    at: Date;
  }): Promise<boolean> {
    const rows = await this.db
      .select({ id: sloDowntimeEvents.id })
      .from(sloDowntimeEvents)
      .where(
        and(
          eq(sloDowntimeEvents.objectiveId, objectiveId),
          or(
            isNull(sloDowntimeEvents.endTime),
            eq(sloDowntimeEvents.startTime, at),
            and(
              lte(sloDowntimeEvents.startTime, at),
              gt(sloDowntimeEvents.endTime, at),
            ),
          ),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /**
   * Change who an ongoing downtime is attributed to from `at` on: the open
   * event ends there and a new one with the same source starts, in one
   * transaction. An event that began at or after `at` changes as a whole.
   * False when the event is gone or already closed.
   */
  async splitDowntimeEvent({
    id,
    at,
    attributionType,
    upstreamSystemId,
  }: {
    id: string;
    at: Date;
    attributionType: AttributionType;
    upstreamSystemId: string | null;
  }): Promise<boolean> {
    return withScopedTransaction({
      db: this.db,
      run: async (tx) => {
        const [event] = await tx
          .select()
          .from(sloDowntimeEvents)
          .where(
            and(eq(sloDowntimeEvents.id, id), isNull(sloDowntimeEvents.endTime)),
          )
          .for("update");
        if (!event) return false;

        if (at <= event.startTime) {
          await tx
            .update(sloDowntimeEvents)
            .set({ attributionType, upstreamSystemId, upstreamSystemName: null })
            .where(eq(sloDowntimeEvents.id, id));
          return true;
        }
        await tx
          .update(sloDowntimeEvents)
          .set({
            endTime: at,
            durationSeconds: (at.getTime() - event.startTime.getTime()) / 1000,
          })
          .where(eq(sloDowntimeEvents.id, id));
        await tx.insert(sloDowntimeEvents).values({
          id: generateId(),
          objectiveId: event.objectiveId,
          systemId: event.systemId,
          startTime: at,
          attributionType,
          upstreamSystemId,
          source: event.source,
        });
        return true;
      },
    });
  }

  async getOpenDowntimeEventsForObjective({
    objectiveId,
  }: {
    objectiveId: string;
  }): Promise<SloDowntimeEvent[]> {
    const rows = await this.db
      .select()
      .from(sloDowntimeEvents)
      .where(
        and(
          eq(sloDowntimeEvents.objectiveId, objectiveId),
          isNull(sloDowntimeEvents.endTime),
        ),
      );
    return rows.map((row) => mapDowntimeEventRow(row));
  }

  /**
   * Get budget consumption for an objective within a time window.
   * Returns total consumed minutes and per-attribution-type breakdown.
   */
  async getDowntimeForWindow({
    objectiveId,
    windowStart,
    windowEnd,
    includeOpen,
    maintenanceWindows,
  }: {
    objectiveId: string;
    windowStart: Date;
    windowEnd: Date;
    /**
     * Whether to count still-open events as ongoing downtime (clamped to `now`).
     * The caller decides this from the system's LIVE health: an open event is
     * only real ongoing downtime if the system is currently down. When false,
     * only closed intervals are counted, so a stale/orphaned open event (a
     * missed-recovery row) has zero effect on the budget.
     */
    includeOpen: boolean;
    /**
     * Optional planned maintenance windows to subtract from consumed downtime
     * (set when the objective opts into `excludeMaintenanceWindows`). Undefined
     * leaves downtime accounting unchanged.
     */
    maintenanceWindows?: MaintenanceWindowInput[];
  }): Promise<{
    totalMinutes: number;
    selfMinutes: number;
    upstreamMinutes: number;
    entries: Array<{
      attributionType: string;
      upstreamSystemId: string | null;
      upstreamSystemName: string | null;
      totalMinutes: number;
    }>;
  }> {
    // Closed intervals that OVERLAP the window: started on/before the window end
    // AND ended on/after the window start. (`endTime >= windowStart` excludes
    // NULL end times, i.e. open events, in SQL.) An ongoing outage that began
    // before `windowStart` still consumes its in-window portion - it is not
    // dropped just because it started earlier.
    const now = new Date();
    const startBound = lte(sloDowntimeEvents.startTime, windowEnd);
    const closedOverlap = gte(sloDowntimeEvents.endTime, windowStart);
    const where = includeOpen
      ? and(
          eq(sloDowntimeEvents.objectiveId, objectiveId),
          startBound,
          or(closedOverlap, isNull(sloDowntimeEvents.endTime)),
        )
      : and(
          eq(sloDowntimeEvents.objectiveId, objectiveId),
          startBound,
          closedOverlap,
        );

    const events = await this.db.select().from(sloDowntimeEvents).where(where);

    // Clamp each event to the window (open events run to `now`) and aggregate.
    return aggregateWindowedDowntime({
      events: events.map((event) => ({
        startTime: event.startTime,
        endTime: event.endTime,
        attributionType: event.attributionType,
        upstreamSystemId: event.upstreamSystemId,
        upstreamSystemName: event.upstreamSystemName,
      })),
      windowStart,
      windowEnd,
      now,
      maintenanceWindows,
    });
  }

  async getRecentDowntimeEvents({
    objectiveId,
    limit,
  }: {
    objectiveId: string;
    limit: number;
  }): Promise<SloDowntimeEvent[]> {
    const rows = await this.db
      .select()
      .from(sloDowntimeEvents)
      .where(eq(sloDowntimeEvents.objectiveId, objectiveId))
      .orderBy(desc(sloDowntimeEvents.startTime), desc(sloDowntimeEvents.id))
      .limit(limit);
    return rows.map((row) => mapDowntimeEventRow(row));
  }

  // ===========================================================================
  // DAILY SNAPSHOTS
  // ===========================================================================

  /**
   * Store the snapshot of a day and move the streak on for it, both or neither,
   * and only once per objective and day: a job run that is delivered again
   * changes nothing.
   */
  async recordDay({
    snapshot,
    streak,
  }: {
    snapshot: Omit<SloDailySnapshot, "id">;
    streak: "increment" | "reset" | "keep";
  }): Promise<{ recorded: boolean }> {
    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(sloDailySnapshots)
        .values({ id: generateId(), ...snapshot })
        .onConflictDoNothing({
          target: [sloDailySnapshots.objectiveId, sloDailySnapshots.date],
        })
        .returning({ id: sloDailySnapshots.id });
      if (inserted.length === 0) return { recorded: false };
      const where = eq(sloStreaks.objectiveId, snapshot.objectiveId);
      if (streak === "increment") {
        const next = sql`${sloStreaks.currentStreak} + 1`;
        await tx
          .update(sloStreaks)
          .set({
            currentStreak: next,
            bestStreak: sql`greatest(${next}, ${sloStreaks.bestStreak})`,
            streakStart: sql`coalesce(${sloStreaks.streakStart}, ${new Date().toISOString()}::timestamp)`,
            bestStreakEnd: sql`case when ${next} > ${sloStreaks.bestStreak} then null else ${sloStreaks.bestStreakEnd} end`,
          })
          .where(where);
      } else if (streak === "reset") {
        // If the running streak was the best, record when it ended.
        await tx
          .update(sloStreaks)
          .set({
            currentStreak: 0,
            streakStart: null,
            bestStreakEnd: sql`case when ${sloStreaks.currentStreak} >= ${sloStreaks.bestStreak} and ${sloStreaks.currentStreak} > 0 then ${new Date().toISOString()}::timestamp else ${sloStreaks.bestStreakEnd} end`,
          })
          .where(where);
      }
      return { recorded: true };
    });
  }

  async getDailySnapshots({
    objectiveId,
    startDate,
    endDate,
  }: {
    objectiveId: string;
    startDate: Date;
    endDate: Date;
  }): Promise<SloDailySnapshot[]> {
    const rows = await this.db
      .select()
      .from(sloDailySnapshots)
      .where(
        and(
          eq(sloDailySnapshots.objectiveId, objectiveId),
          gte(sloDailySnapshots.date, startDate),
          lte(sloDailySnapshots.date, endDate),
        ),
      );
    return rows.map((row) => mapSnapshotRow(row));
  }

  // ===========================================================================
  // STREAKS
  // ===========================================================================

  async getStreak({
    objectiveId,
  }: {
    objectiveId: string;
  }): Promise<SloStreak | undefined> {
    const [row] = await this.db
      .select()
      .from(sloStreaks)
      .where(eq(sloStreaks.objectiveId, objectiveId));
    return row ? mapStreakRow(row) : undefined;
  }

  async getAllStreaks(): Promise<SloStreak[]> {
    const rows = await this.db.select().from(sloStreaks);
    return rows.map((row) => mapStreakRow(row));
  }

  // ===========================================================================
  // ACHIEVEMENTS
  // ===========================================================================

  async getAchievements({
    systemId,
  }: {
    systemId: string;
  }): Promise<SloAchievement[]> {
    const rows = await this.db
      .select()
      .from(sloAchievements)
      .where(eq(sloAchievements.systemId, systemId));
    return rows.map((row) => mapAchievementRow(row));
  }

  async getRecentMilestones({
    limit,
  }: {
    limit: number;
  }): Promise<SloAchievement[]> {
    const rows = await this.db
      .select()
      .from(sloAchievements)
      .orderBy(desc(sloAchievements.unlockedAt), desc(sloAchievements.id))
      .limit(limit);
    return rows.map((row) => mapAchievementRow(row));
  }

  async hasAchievement({
    systemId,
    achievement,
  }: {
    systemId: string;
    achievement: string;
  }): Promise<boolean> {
    const [existing] = await this.db
      .select({ id: sloAchievements.id })
      .from(sloAchievements)
      .where(
        and(
          eq(sloAchievements.systemId, systemId),
          eq(sloAchievements.achievement, achievement),
        ),
      )
      .limit(1);
    return !!existing;
  }

  async unlockAchievement({
    systemId,
    achievement,
  }: {
    systemId: string;
    achievement: string;
  }): Promise<SloAchievement | undefined> {
    // Idempotent: skip if already unlocked
    if (await this.hasAchievement({ systemId, achievement })) {
      return undefined;
    }

    const id = generateId();
    await this.db.insert(sloAchievements).values({
      id,
      systemId,
      achievement,
      unlockedAt: new Date(),
    });

    const [row] = await this.db
      .select()
      .from(sloAchievements)
      .where(eq(sloAchievements.id, id));
    return mapAchievementRow(row);
  }

  async deleteAchievementsForSystem({
    systemId,
  }: {
    systemId: string;
  }): Promise<void> {
    await this.db
      .delete(sloAchievements)
      .where(eq(sloAchievements.systemId, systemId));
  }
}

// =============================================================================
// ROW MAPPERS
// =============================================================================

function mapObjectiveRow(
  row: typeof sloObjectives.$inferSelect,
): SloObjective {
  return {
    id: row.id,
    systemId: row.systemId,
    healthCheckConfigurationId: row.healthCheckConfigurationId,
    target: row.target,
    windowDays: row.windowDays,
    dependencyExclusion: row.dependencyExclusion as SloObjective["dependencyExclusion"],
    excludedDependencyIds: (row.excludedDependencyIds as string[] | null) ?? undefined,
    excludeMaintenanceWindows: row.excludeMaintenanceWindows,
    burnRateThresholds: {
      warningPercent: row.burnRateWarningPercent,
      criticalPercent: row.burnRateCriticalPercent,
      fastBurnMultiplier: row.burnRateFastBurnMultiplier,
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapDowntimeEventRow(
  row: typeof sloDowntimeEvents.$inferSelect,
): SloDowntimeEvent {
  return {
    id: row.id,
    objectiveId: row.objectiveId,
    systemId: row.systemId,
    startTime: row.startTime,
    endTime: row.endTime,
    durationSeconds: row.durationSeconds,
    attributionType: row.attributionType as SloDowntimeEvent["attributionType"],
    upstreamSystemId: row.upstreamSystemId,
    upstreamSystemName: row.upstreamSystemName,
    // NULL rows (persisted before the column existed) are read as "healthcheck".
    source: (row.source as SloDowntimeEvent["source"]) ?? "healthcheck",
  };
}

function mapSnapshotRow(
  row: typeof sloDailySnapshots.$inferSelect,
): SloDailySnapshot {
  return {
    id: row.id,
    objectiveId: row.objectiveId,
    date: row.date,
    availabilityPercent: row.availabilityPercent,
    budgetConsumedMinutes: row.budgetConsumedMinutes,
    budgetRemainingPercent: row.budgetRemainingPercent,
    burnRate: row.burnRate,
    streakDays: row.streakDays,
  };
}

function mapStreakRow(row: typeof sloStreaks.$inferSelect): SloStreak {
  return {
    objectiveId: row.objectiveId,
    systemId: row.systemId,
    currentStreak: row.currentStreak,
    bestStreak: row.bestStreak,
    streakStart: row.streakStart,
    bestStreakEnd: row.bestStreakEnd,
  };
}

function mapAchievementRow(
  row: typeof sloAchievements.$inferSelect,
): SloAchievement {
  return {
    id: row.id,
    systemId: row.systemId,
    achievement: row.achievement as SloAchievement["achievement"],
    unlockedAt: row.unlockedAt,
  };
}
