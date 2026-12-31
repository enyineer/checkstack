/**
 * Drizzle-backed implementation of `RunStore`. The dispatch engine uses
 * this for every run / step / wait-lock write so durability survives
 * process restarts.
 *
 * Kept thin: each method maps almost 1:1 to a DB statement. Concurrency
 * and consistency concerns live in the calling code (the dispatcher and
 * trigger subscriber).
 */
import { automationRunsCounter } from "../usage-counter";
import { toRecord } from "@checkstack/common";
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  sql,
  gte,
} from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import {
  normalizeRunSubject,
  type RunSubject,
} from "@checkstack/automation-common";

import {
  automationDwellTimers,
  automationRunState,
  automationRunSteps,
  automationRuns,
  automationWaitLocks,
  automationWakeIndex,
  automations,
} from "../schema";
import { DwellGoneError } from "./types";
import type {
  CreateRunInput,
  CreateStepInput,
  QueuedRun,
  CreateWaitLockInput,
  CreateWaitLockWithRefsInput,
  LoadedRun,
  LoadedStep,
  LoadedWaitLock,
  RunStore,
  WaitLockKind,
} from "./types";
import { parseWaitConfig } from "./snapshots";
import type { RunSecretRegistry } from "./run-secret-registry";

type Schema = {
  automationRuns: typeof automationRuns;
  automationRunSteps: typeof automationRunSteps;
  automationWaitLocks: typeof automationWaitLocks;
  automationRunState: typeof automationRunState;
  automationWakeIndex: typeof automationWakeIndex;
  automationDwellTimers: typeof automationDwellTimers;
};

/** The kind-level wildcard ref for a `${kind}:${id}` ref. */
function wildcardRefFor(ref: string): string {
  const colon = ref.indexOf(":");
  const kind = colon === -1 ? ref : ref.slice(0, colon);
  return `${kind}:*`;
}

/** What a run store announces after a create / status change. */
export interface RunChange {
  runId: string;
  automationId: string;
  /** The run's context key, else null. */
  contextKey: string | null;
  /** Every system the run is or was about. */
  systemIds: string[];
  status: "pending" | "running" | "waiting" | "success" | "failed" | "cancelled" | "skipped";
  /** The masked run error (terminal changes only). */
  errorMessage?: string | null;
  /** The trigger event that started the run. */
  triggerEventId?: string | null;
}

/** A run that has not ended. */
export const ACTIVE_RUN_STATUSES = ["pending", "running", "waiting"] as const;

/**
 * Predicate for "active runs of this automation". When `contextKey` is
 * `undefined` the filter is per-automation (the default concurrency
 * scope); when provided (string or `null`) it additionally narrows to
 * that context key (the per-context-key scope) - `null` matches runs
 * with no context key.
 */
function activeRunsPredicate(
  automationId: string,
  contextKey: string | null | undefined,
) {
  const conditions = [
    eq(automationRuns.automationId, automationId),
    inArray(automationRuns.status, [...ACTIVE_RUN_STATUSES]),
  ];
  if (contextKey !== undefined) {
    conditions.push(
      contextKey === null
        ? isNull(automationRuns.contextKey)
        : eq(automationRuns.contextKey, contextKey),
    );
  }
  return and(...conditions);
}

/** Waiting runs of this automation; `contextKey` as in {@link activeRunsPredicate}. */
function queuedRunsPredicate(automationId: string, contextKey?: string | null) {
  return and(
    activeRunsPredicate(automationId, contextKey),
    eq(automationRuns.status, "pending"),
  );
}

/**
 * The database's clock, as UTC: arrival order across instances. The time of the
 * statement, so two columns of one insert get the same value; it is sent after
 * the bucket's lock is held, so the order holds.
 */
const queuedNow = sql`(statement_timestamp() AT TIME ZONE 'UTC')`;

/** Delete what a canceled run could continue from. */
export async function deleteSuspendedState({
  tx,
  runIds,
}: {
  tx: Pick<SafeDatabase<Schema>, "delete">;
  runIds: string[];
}): Promise<void> {
  if (runIds.length === 0) return;
  await tx
    .delete(automationWaitLocks)
    .where(inArray(automationWaitLocks.runId, runIds));
  await tx
    .delete(automationRunState)
    .where(inArray(automationRunState.runId, runIds));
}

function toLoadedRun(row: typeof automationRuns.$inferSelect): LoadedRun {
  return {
    id: row.id,
    automationId: row.automationId,
    triggerId: row.triggerId,
    triggerEventId: row.triggerEventId,
    triggerPayload: row.triggerPayload,
    contextKey: row.contextKey,
    subject: row.subject === null ? null : normalizeRunSubject(row.subject),
    status: row.status,
    errorMessage: row.errorMessage,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  };
}

export function createRunStore(
  db: SafeDatabase<Schema>,
  logger?: Logger,
  /**
   * Run-scoped secret values accumulated during dispatch. When provided,
   * step `resultPayload` / `errorMessage` and run-level `errorMessage` are
   * masked (Jenkins-style, by-value) BEFORE persistence, so no resolved
   * secret can reach a DTO / run-detail page. Optional so tests / older
   * boots degrade to no masking.
   */
  secretRegistry?: RunSecretRegistry,
  /**
   * Called (fire-and-forget) after a run row is created or changes status,
   * with the run's systems, its context key and its new status. Lets a consumer refresh the views that list
   * runs. A throw is swallowed: announcing must never fail the run.
   */
  onRunChanged?: (change: RunChange) => void,
): RunStore {
  const announce = (change: RunChange) => {
    if (!onRunChanged) return;
    try {
      onRunChanged(change);
    } catch (error) {
      logger?.warn(`automation run change announcement failed: ${String(error)}`);
    }
  };
  return {
    async createRun(input: CreateRunInput): Promise<string> {
      const subject = normalizeRunSubject(input.subject);
      const { dwellId, initialState } = input;
      const status: RunChange["status"] =
        input.skipped === undefined ? (input.queued ? "pending" : "running") : "skipped";
      const row = await db.transaction(async (tx) => {
        if (dwellId !== undefined) {
          const deleted = await tx
            .delete(automationDwellTimers)
            .where(eq(automationDwellTimers.id, dwellId))
            .returning({ id: automationDwellTimers.id });
          if (deleted.length === 0) throw new DwellGoneError({ dwellId });
        }
        const [inserted] = await tx
          .insert(automationRuns)
          .values({
            automationId: input.automationId,
            triggerId: input.triggerId,
            triggerEventId: input.triggerEventId,
            triggerPayload: input.triggerPayload,
            triggerPayloadVersion: input.triggerPayloadVersion ?? 1,
            contextKey: input.contextKey,
            dispatchKey: input.dispatchKey,
            subject,
            systemIds: subject.systems,
            status,
            queuedAt: input.queued ? queuedNow : null,
            queuedEvent: input.queued ?? null,
            // `runHasStarted` compares it with `queuedAt`: equal until it starts.
            ...(input.queued || input.skipped !== undefined ? { startedAt: queuedNow } : {}),
            ...(input.skipped === undefined
              ? {}
              : {
                  errorMessage: input.skipped,
                  finishedAt: new Date(),
                }),
          })
          .returning({ id: automationRuns.id });
        if (!inserted) throw new Error("createRun: insert returned no rows");
        // Nothing to mask yet: the run has not resolved any secret.
        if (initialState) {
          await tx.insert(automationRunState).values({
            runId: inserted.id,
            scopeSnapshot: initialState.scopeSnapshot,
            owner: initialState.owner,
            // The instance's clock, as every later heartbeat: the column has
            // no zone, so a database default would follow the session's.
            lastHeartbeatAt: new Date(),
            updatedAt: new Date(),
          });
        }
        return inserted;
      });
      automationRunsCounter.current?.increment();
      announce({
        runId: row.id,
        automationId: input.automationId,
        triggerEventId: input.triggerEventId ?? null,
        contextKey: input.contextKey ?? null,
        systemIds: subject.systems,
        status,
        ...(input.skipped === undefined ? {} : { errorMessage: input.skipped }),
      });
      return row.id;
    },

    async hasRunFor({ automationId, dispatchKey }): Promise<boolean> {
      const rows = await db
        .select({ id: automationRuns.id })
        .from(automationRuns)
        .where(
          and(
            eq(automationRuns.automationId, automationId),
            eq(automationRuns.dispatchKey, dispatchKey),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },

    async updateRunStatus(runId, status, errorMessage): Promise<boolean> {
      const isTerminal =
        status === "success" ||
        status === "failed" ||
        status === "cancelled" ||
        status === "skipped";
      // Mask the run-level error before persisting (a provider HTTP error
      // could embed a resolved credential).
      const maskedError =
        errorMessage === undefined
          ? null
          : (secretRegistry?.maskText(runId, errorMessage) ?? errorMessage);
      const updatedRows = await db
        .update(automationRuns)
        .set({
          status,
          errorMessage: maskedError,
          finishedAt: isTerminal ? new Date() : null,
        })
        .where(
          and(
            eq(automationRuns.id, runId),
            inArray(automationRuns.status, [...ACTIVE_RUN_STATUSES]),
          ),
        )
        .returning({
          contextKey: automationRuns.contextKey,
          systemIds: automationRuns.systemIds,
          automationId: automationRuns.automationId,
          triggerEventId: automationRuns.triggerEventId,
        });
      // Drop the run's accumulated mask set once it is terminal (memory-only).
      if (isTerminal) secretRegistry?.drop(runId);
      const updated = updatedRows[0];
      if (!updated) return false;
      announce({
        runId,
        automationId: updated.automationId,
        contextKey: updated.contextKey,
        systemIds: updated.systemIds,
        status,
        errorMessage: maskedError,
        triggerEventId: updated.triggerEventId,
      });
      return true;
    },

    async loadRun(runId: string): Promise<LoadedRun | undefined> {
      const rows = await db
        .select()
        .from(automationRuns)
        .where(eq(automationRuns.id, runId))
        .limit(1);
      const row = rows[0];
      return row && toLoadedRun(row);
    },

    async updateRunSubject(runId: string, subject: RunSubject): Promise<void> {
      const after = normalizeRunSubject(subject);
      await db
        .update(automationRuns)
        .set({
          subject: after,
          // The run stays listed for the systems it was about before.
          ...(after.systems.length > 0
            ? {
                systemIds: sql`(SELECT array_agg(DISTINCT id) FROM unnest(${automationRuns.systemIds} || ${sql.param(after.systems, automationRuns.systemIds)}) AS id)`,
              }
            : {}),
        })
        .where(eq(automationRuns.id, runId));
    },

    async countActiveRuns(
      automationId: string,
      contextKey?: string | null,
    ): Promise<number> {
      const rows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(automationRuns)
        .where(activeRunsPredicate(automationId, contextKey));
      return rows[0]?.count ?? 0;
    },

    async hasActiveRun(
      automationId: string,
      contextKey?: string | null,
    ): Promise<boolean> {
      const rows = await db
        .select({ id: automationRuns.id })
        .from(automationRuns)
        .where(activeRunsPredicate(automationId, contextKey))
        .limit(1);
      return rows.length > 0;
    },

    async cancelActiveRuns(
      automationId: string,
      reason: string,
      contextKey?: string | null,
    ): Promise<string[]> {
      // The status and the teardown commit together: a wake that sees the
      // canceled status finds no wait lock, and an execution in progress finds
      // its state row gone before its next step and stops.
      const ids = await db.transaction(async (tx) => {
        const rows = await tx
          .update(automationRuns)
          .set({
            status: "cancelled",
            errorMessage: reason,
            finishedAt: new Date(),
          })
          .where(activeRunsPredicate(automationId, contextKey))
          .returning({ id: automationRuns.id });
        const cancelled = rows.map((r) => r.id);
        await deleteSuspendedState({ tx, runIds: cancelled });
        return cancelled;
      });
      // The mask sets stay: a canceled run may be in the middle of a step here,
      // whose output is still stored. Its execution drops them when it stops.
      return ids;
    },

    async countQueuedRuns(automationId, contextKey): Promise<number> {
      const rows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(automationRuns)
        .where(queuedRunsPredicate(automationId, contextKey));
      return rows[0]?.count ?? 0;
    },

    async hasQueueFullRun({ automationId, contextKey, reason }): Promise<boolean> {
      const oldestWaiting = db
        .select({ at: sql`min(${automationRuns.queuedAt})` })
        .from(automationRuns)
        .where(queuedRunsPredicate(automationId, contextKey));
      const rows = await db
        .select({ id: automationRuns.id })
        .from(automationRuns)
        .where(
          and(
            eq(automationRuns.automationId, automationId),
            eq(automationRuns.status, "skipped"),
            eq(automationRuns.errorMessage, reason),
            contextKey === undefined
              ? undefined
              : contextKey === null
                ? isNull(automationRuns.contextKey)
                : eq(automationRuns.contextKey, contextKey),
            gte(automationRuns.startedAt, sql`(${oldestWaiting})`),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },

    async recordSkippedEvent(automationId): Promise<void> {
      // One statement, so events dropped at once on several instances all count.
      await db
        .update(automations)
        .set({
          skippedCount: sql`${automations.skippedCount} + 1`,
          lastSkippedAt: new Date(),
        })
        .where(eq(automations.id, automationId));
    },

    async listQueuedContextKeys(automationId) {
      const rows = await db
        .selectDistinct({ contextKey: automationRuns.contextKey })
        .from(automationRuns)
        .where(queuedRunsPredicate(automationId));
      return rows.map((row) => row.contextKey);
    },

    async nextQueuedRun({ automationId, contextKey }): Promise<QueuedRun | undefined> {
      const [row] = await db
        .select()
        .from(automationRuns)
        .where(queuedRunsPredicate(automationId, contextKey))
        .orderBy(automationRuns.queuedAt, automationRuns.id)
        .limit(1);
      return (
        row && {
          ...toLoadedRun(row),
          triggerPayloadVersion: row.triggerPayloadVersion,
          queuedEvent: row.queuedEvent,
        }
      );
    },

    async claimQueuedRun({
      runId,
      startedAt,
      triggerPayload,
      triggerPayloadVersion,
      initialState,
    }): Promise<boolean> {
      const claimed = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(automationRuns)
          .set({ status: "running", startedAt, triggerPayload, triggerPayloadVersion })
          .where(and(eq(automationRuns.id, runId), eq(automationRuns.status, "pending")))
          .returning({
            automationId: automationRuns.automationId,
            contextKey: automationRuns.contextKey,
            systemIds: automationRuns.systemIds,
            triggerEventId: automationRuns.triggerEventId,
          });
        if (!row) return;
        await tx.insert(automationRunState).values({
          runId,
          scopeSnapshot: initialState.scopeSnapshot,
          owner: initialState.owner,
          lastHeartbeatAt: new Date(),
          updatedAt: new Date(),
        });
        return row;
      });
      if (!claimed) return false;
      announce({ runId, status: "running", ...claimed });
      return true;
    },

    async cancelQueuedRuns({ automationId, reason }): Promise<number> {
      const rows = await db
        .update(automationRuns)
        .set({ status: "cancelled", errorMessage: reason, finishedAt: new Date() })
        .where(queuedRunsPredicate(automationId))
        .returning({
          runId: automationRuns.id,
          contextKey: automationRuns.contextKey,
          systemIds: automationRuns.systemIds,
          triggerEventId: automationRuns.triggerEventId,
        });
      for (const row of rows) {
        announce({ ...row, automationId, status: "cancelled", errorMessage: reason });
      }
      return rows.length;
    },

    async findAutomationsWithQueuedRuns(): Promise<string[]> {
      const rows = await db
        .selectDistinct({ automationId: automationRuns.automationId })
        .from(automationRuns)
        .where(eq(automationRuns.status, "pending"));
      return rows.map((row) => row.automationId);
    },

    async createStep(input: CreateStepInput): Promise<string> {
      const [row] = await db
        .insert(automationRunSteps)
        .values({
          runId: input.runId,
          actionPath: input.actionPath,
          actionId: input.actionId,
          actionKind: input.actionKind,
          providerActionId: input.providerActionId,
          status: "running",
          attempts: 1,
        })
        .returning({ id: automationRunSteps.id });
      if (!row) throw new Error("createStep: insert returned no rows");
      // Link the step to its run so updateStep (which carries only stepId)
      // can find the run's mask set.
      secretRegistry?.linkStep(row.id, input.runId);
      return row.id;
    },

    async updateStep(stepId, patch): Promise<void> {
      const isTerminal =
        patch.status === "success" ||
        patch.status === "failed" ||
        patch.status === "skipped";
      // Mask resolved secret values out of the step output BEFORE persist —
      // this is the run-wide choke point covering ALL actions (provider,
      // log, etc.), not just the script/collector source-side masking.
      const maskedError =
        patch.errorMessage === undefined
          ? null
          : (secretRegistry?.maskTextForStep(stepId, patch.errorMessage) ??
            patch.errorMessage);
      const maskedPayload =
        patch.resultPayload === undefined
          ? null
          : (secretRegistry?.maskDeepForStep(stepId, patch.resultPayload) ??
            patch.resultPayload);
      const set: Record<string, unknown> = {
        status: patch.status,
        errorMessage: maskedError,
        resultPayload: maskedPayload,
      };
      if (isTerminal) set.finishedAt = new Date();
      if (patch.incrementAttempts) {
        set.attempts = sql`${automationRunSteps.attempts} + 1`;
      }
      await db
        .update(automationRunSteps)
        .set(set)
        .where(eq(automationRunSteps.id, stepId));
    },

    async findStepByPath(runId, actionPath): Promise<LoadedStep | undefined> {
      const rows = await db
        .select()
        .from(automationRunSteps)
        .where(
          and(
            eq(automationRunSteps.runId, runId),
            eq(automationRunSteps.actionPath, actionPath),
          ),
        )
        .orderBy(desc(automationRunSteps.startedAt))
        .limit(1);
      const row = rows[0];
      if (!row) return;
      return {
        id: row.id,
        runId: row.runId,
        actionPath: row.actionPath,
        actionId: row.actionId,
        actionKind: row.actionKind,
        status: row.status,
        attempts: row.attempts,
        errorMessage: row.errorMessage,
        resultPayload: row.resultPayload,
        startedAt: row.startedAt,
        finishedAt: row.finishedAt,
      };
    },

    async createWaitLock(input: CreateWaitLockInput): Promise<string> {
      const [row] = await db
        .insert(automationWaitLocks)
        .values({
          runId: input.runId,
          actionPath: input.actionPath,
          kind: input.kind,
          eventId: input.eventId,
          contextKey: input.contextKey,
          filterTemplate: input.filterTemplate,
          timeoutAt: input.timeoutAt,
          // Serialization boundary: UntilWaitConfig is a plain JSON object.
          waitConfig: input.waitConfig ? toRecord(input.waitConfig) : undefined,
        })
        .returning({ id: automationWaitLocks.id });
      if (!row) throw new Error("createWaitLock: insert returned no rows");
      return row.id;
    },

    async createWaitLockWithWakeRefs(
      input: CreateWaitLockWithRefsInput,
    ): Promise<string> {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .insert(automationWaitLocks)
          .values({
            runId: input.runId,
            actionPath: input.actionPath,
            kind: "until",
            eventId: input.eventId,
            contextKey: input.contextKey,
            filterTemplate: null,
            timeoutAt: input.timeoutAt,
            // Serialization boundary — see createWaitLock.
            waitConfig: toRecord(input.waitConfig),
          })
          .returning({ id: automationWaitLocks.id });
        if (!row) {
          throw new Error("createWaitLockWithWakeRefs: insert returned no rows");
        }
        // De-dupe refs in-process before the insert (the unique index is the
        // cross-process arm-race guard; this keeps the VALUES list tight).
        const uniqueRefs = [...new Set(input.wakeRefs)];
        if (uniqueRefs.length > 0) {
          await tx
            .insert(automationWakeIndex)
            .values(
              uniqueRefs.map((ref) => ({ waitLockId: row.id, ref })),
            )
            .onConflictDoNothing({
              target: [
                automationWakeIndex.waitLockId,
                automationWakeIndex.ref,
              ],
            });
        }
        return row.id;
      });
    },

    async loadWaitLock(id) {
      const rows = await db
        .select()
        .from(automationWaitLocks)
        .where(eq(automationWaitLocks.id, id))
        .limit(1);
      const row = rows[0];
      if (!row) return;
      return mapWaitLock(row, logger);
    },

    async findWaitLocksFor(
      eventId: string,
      contextKey: string | null,
    ): Promise<LoadedWaitLock[]> {
      const filters = [
        eq(automationWaitLocks.eventId, eventId),
        contextKey === null
          ? isNull(automationWaitLocks.contextKey)
          : eq(automationWaitLocks.contextKey, contextKey),
      ];
      const rows = await db
        .select()
        .from(automationWaitLocks)
        .where(and(...filters));
      return rows.map((r) => mapWaitLock(r, logger));
    },

    async findWaitLocksByWakeRef(ref: string): Promise<LoadedWaitLock[]> {
      // The generalized form of findWaitLocksFor: join the wake-index onto
      // the wait locks and match the exact ref OR the kind-level wildcard.
      const wildcard = wildcardRefFor(ref);
      const rows = await db
        .select({ lock: automationWaitLocks })
        .from(automationWaitLocks)
        .innerJoin(
          automationWakeIndex,
          eq(automationWakeIndex.waitLockId, automationWaitLocks.id),
        )
        .where(
          and(
            eq(automationWaitLocks.kind, "until"),
            inArray(automationWakeIndex.ref, [ref, wildcard]),
          ),
        );
      // A wait may match on both the exact ref and the wildcard; de-dupe by id.
      const byId = new Map<string, LoadedWaitLock>();
      for (const r of rows) {
        if (!byId.has(r.lock.id)) byId.set(r.lock.id, mapWaitLock(r.lock, logger));
      }
      return [...byId.values()];
    },

    async findWaitLocksByKind(kind): Promise<LoadedWaitLock[]> {
      const rows = await db
        .select()
        .from(automationWaitLocks)
        .where(eq(automationWaitLocks.kind, kind));
      return rows.map((r) => mapWaitLock(r, logger));
    },

    async findWaitLocksByRun(runId): Promise<LoadedWaitLock[]> {
      const rows = await db
        .select()
        .from(automationWaitLocks)
        .where(eq(automationWaitLocks.runId, runId));
      return rows.map((r) => mapWaitLock(r, logger));
    },

    async deleteWaitLock(id: string): Promise<void> {
      await db.delete(automationWaitLocks).where(eq(automationWaitLocks.id, id));
    },

    async markWaitLockWoken({ id, wokenAt, payload }) {
      await db
        .update(automationWaitLocks)
        .set({ wokenAt, wakePayload: payload })
        .where(
          and(eq(automationWaitLocks.id, id), isNull(automationWaitLocks.wokenAt)),
        );
      return this.loadWaitLock(id);
    },

    async findWokenWaitLocks(): Promise<LoadedWaitLock[]> {
      const rows = await db
        .select({ lock: automationWaitLocks })
        .from(automationWaitLocks)
        .innerJoin(automationRuns, eq(automationRuns.id, automationWaitLocks.runId))
        .where(
          and(
            isNotNull(automationWaitLocks.wokenAt),
            eq(automationRuns.status, "waiting"),
          ),
        );
      return rows.map((r) => mapWaitLock(r.lock, logger));
    },

    async sweepExpiredWaitLocks(now: Date): Promise<LoadedWaitLock[]> {
      const rows = await db
        .select()
        .from(automationWaitLocks)
        .where(
          and(
            isNotNull(automationWaitLocks.timeoutAt),
            lte(automationWaitLocks.timeoutAt, now),
          ),
        );
      return rows.map((r) => mapWaitLock(r, logger));
    },
  };
}

/** Map a wait-lock row to the engine's {@link LoadedWaitLock}. */
function mapWaitLock(
  row: typeof automationWaitLocks.$inferSelect,
  logger?: Logger,
): LoadedWaitLock {
  return {
    id: row.id,
    runId: row.runId,
    actionPath: row.actionPath,
    kind: row.kind as WaitLockKind,
    eventId: row.eventId,
    contextKey: row.contextKey,
    filterTemplate: row.filterTemplate,
    timeoutAt: row.timeoutAt,
    // Parse the stored config on load — a drifted/hand-edited row degrades
    // to null (engine treats the `until` lock as gone) instead of being
    // trusted as a wrongly-typed UntilWaitConfig.
    waitConfig: parseWaitConfig({
      value: row.waitConfig,
      logger,
      context: `Wait lock ${row.id}`,
    }),
    wokenAt: row.wokenAt,
    wakePayload: row.wakePayload,
    createdAt: row.createdAt,
  };
}
