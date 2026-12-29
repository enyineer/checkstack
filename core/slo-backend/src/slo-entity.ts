/**
 * The reactive `slo` entity (reactive automation engine §10.7, §9.2).
 *
 * Model B PLUGIN-BACKED + COMPUTED entity. There is NO framework
 * `entity_state` row for an SLO. The current state is assembled on demand by
 * the `read` accessor from two sources:
 *
 *   - `slo_streaks` + `slo_objectives` (authoritative tables) supply
 *     `currentStreak` / `bestStreak` / `systemId` / `target`, and
 *   - the SLO engine COMPUTES `budgetRemainingPercent` (and re-surfaces
 *     `target`) on the fly via `computeStatus` (downtime aggregation over the
 *     objective's window).
 *
 * The streak-persist site (the daily snapshot job) drives its write through
 * `handle.mutate({ id: objectiveId, apply })`: `apply` persists the streak to
 * `slo_streaks` (the plugin's own write) and returns the freshly-computed
 * view. The framework snapshots `prev` via `read` BEFORE the write, appends
 * the transition log, and emits `ENTITY_CHANGED`.
 *
 * Per §9.2 the SLO budget IS the entity, and the four removed threshold hooks
 * (`budget.warning/critical/exhausted`, `streak.broken`) become derived
 * `numeric_state` / `state` conditions over
 * `state.slo.<objectiveId>.budgetRemainingPercent` + `currentStreak`. The
 * change deriver therefore emits NO legacy trigger events — operators author
 * thresholds as reactive conditions, not pre-baked event triggers.
 */
import { entityKind } from "@checkstack/common";
import { sloAccess } from "@checkstack/slo-common";
import { z } from "zod";
import type { EntityHandle, EntityMutationOpts, EntityRead } from "@checkstack/automation-backend-api";
import { defineEntityType, withEntityWrite } from "@checkstack/automation-backend-api";

import type { SloService } from "./service";
import type { SloEngine } from "./slo-engine";

export const SLO_ENTITY_KIND = entityKind("slo");

export const SloEntityStateSchema = z.object({
  objectiveId: z.string(),
  systemId: z.string(),
  target: z.number(),
  budgetRemainingPercent: z.number(),
  currentStreak: z.number().int().nonnegative(),
  bestStreak: z.number().int().nonnegative(),
});

export type SloEntityState = z.infer<typeof SloEntityStateSchema>;

/** The reactive `slo` entity: its kind and state schema. */
export const sloEntity = defineEntityType({
  kind: SLO_ENTITY_KIND,
  state: SloEntityStateSchema,
  readRequires: ({ id }) => [{ rule: sloAccess.slo.read, ids: [id] }],
});


/**
 * Compute the reactive `slo` view for a single objective: read the objective
 * config + streak, compute the error-budget remaining via the engine, and
 * assemble the `{ objectiveId, systemId, target, budgetRemainingPercent,
 * currentStreak, bestStreak }` subset. Returns `undefined` when the objective
 * no longer exists (missing ids are omitted from the batched `read`).
 *
 * Compute-on-read (not materialized): the budget is a pure function of the
 * objective's append-only downtime history over its rolling window. Storing a
 * second copy would duplicate the engine's source of truth and risk drift; a
 * read recomputes from the same tables the API already reads. See the change
 * doc for the cost assessment.
 */
export async function computeSloEntityState(args: {
  service: SloService;
  engine: SloEngine;
  objectiveId: string;
}): Promise<SloEntityState | undefined> {
  const { service, engine, objectiveId } = args;
  const objective = await service.getObjective({ id: objectiveId });
  if (!objective) return undefined;

  const [status, streak] = await Promise.all([
    engine.computeStatus({ objective }),
    service.getStreak({ objectiveId }),
  ]);

  return {
    objectiveId,
    systemId: objective.systemId,
    target: objective.target,
    budgetRemainingPercent: status.errorBudgetRemainingPercent,
    currentStreak: streak?.currentStreak ?? 0,
    bestStreak: streak?.bestStreak ?? 0,
  };
}

/**
 * Assemble the view from the PUBLISHED budget (`slo_budget_evaluations`) plus
 * the objective and streak tables. Database reads only, no RPC, so it may run
 * inside an advisory-lock transaction. Undefined when the objective is gone
 * or has no published budget yet.
 */
export async function readPublishedSloEntityState(args: {
  service: SloService;
  objectiveId: string;
}): Promise<SloEntityState | undefined> {
  const { service, objectiveId } = args;
  const [objective, streak, published] = await Promise.all([
    service.getObjective({ id: objectiveId }),
    service.getStreak({ objectiveId }),
    service.getBudgetEvaluations([objectiveId]),
  ]);
  const budget = published.get(objectiveId);
  if (!objective || !budget) return undefined;
  return {
    objectiveId,
    systemId: objective.systemId,
    target: objective.target,
    budgetRemainingPercent: budget.budgetRemainingPercent,
    currentStreak: streak?.currentStreak ?? 0,
    bestStreak: streak?.bestStreak ?? 0,
  };
}

/**
 * Build the PLUGIN-BACKED `read` accessor for the `slo` entity.
 *
 * `budgetRemainingPercent` is the PUBLISHED budget (the last evaluation, see
 * `sloBudgetEvaluations`), not the live one: the live budget moves with the
 * clock during an open downtime, so a live read would snapshot `prev` and
 * `next` at the same instant and never see a crossing. An objective that was
 * never evaluated falls back to the live computation
 * ({@link computeSloEntityState}). Missing objectives are omitted.
 */
export function createSloEntityRead(deps: {
  service: SloService;
  engine: SloEngine;
}): EntityRead<SloEntityState> {
  const { service, engine } = deps;
  return async (ids) => {
    if (ids.length === 0) return {};
    const out: Record<string, SloEntityState> = {};
    await Promise.all(
      ids.map(async (objectiveId) => {
        const state =
          (await readPublishedSloEntityState({ service, objectiveId })) ??
          (await computeSloEntityState({ service, engine, objectiveId }));
        if (state) out[objectiveId] = state;
      }),
    );
    return out;
  };
}

/**
 * Drive the streak-persist write through `handle.mutate` (§10.7). `apply`
 * performs the REAL `slo_streaks` write (the plugin's own db/tx) and returns
 * the freshly-computed `slo` view (budget recomputed + post-write streak).
 * The framework snapshots `prev` via `read` BEFORE the write, appends the
 * transition log, and emits `ENTITY_CHANGED`. No-op (no emit) when the
 * recomputed view is structurally equal to `prev`.
 *
 * When no handle is available (tests / before wiring), the write still runs
 * — the entity reactivity is layered on top, never required for the streak
 * write to succeed. Errors from the entity layer are routed to `onError` so a
 * mirror/transition failure never breaks the daily job.
 */
export async function writeSloEntity(args: {
  handle: EntityHandle<SloEntityState> | undefined;
  objectiveId: string;
  opts?: EntityMutationOpts;
  apply: () => Promise<SloEntityState>;
  onError?: (error: unknown) => void;
}): Promise<void> {
  const { handle, objectiveId, opts, apply, onError } = args;
  if (!handle) {
    await apply();
    return;
  }
  // A wired handle routes through the shared guard; the daily-job caller wants
  // an entity-layer (mirror/transition) failure to be fail-soft so it never
  // breaks the streak persist, so errors are routed to `onError` rather than
  // rethrown (the bespoke SLO behavior the shared guard does not encode).
  try {
    await withEntityWrite({ handle, id: objectiveId, opts, apply });
  } catch (error) {
    onError?.(error);
  }
}

/** One live evaluation of an objective's window. */
export interface LiveSloBudget {
  /** Error budget left, in percent of the window's budget. */
  budgetRemainingPercent: number;
  /** Availability over the window, in percent (null for an empty window). */
  availability: number | null;
}

/** A budget evaluation that was just published. */
export interface PublishedSloBudget extends LiveSloBudget {
  objectiveId: string;
  evaluatedAt: Date;
}

/** Per-objective critical section (an advisory xact lock in production). */
export type SloEntitySerializer = <T>(args: {
  objectiveId: string;
  fn: () => Promise<T>;
}) => Promise<T>;

/** Advisory-lock key of the per-objective `slo` entity critical section. */
export function sloEntityLockKey(objectiveId: string): string {
  return `slo.entity:${objectiveId}`;
}

/**
 * Re-evaluate one objective's live budget and publish it through the `slo`
 * entity, so a threshold crossing since the last evaluation becomes a real
 * `prev -> next` change.
 *
 * The live budget is computed FIRST, outside any lock (it issues RPCs: health,
 * maintenance windows). Only the publish runs inside `serialize`: snapshot
 * `prev` (database reads), write the evaluation, diff and emit. Two concurrent
 * evaluations of one objective therefore emit one transition, not two. An
 * evaluation older than the published one never overwrites it.
 *
 * The first evaluation of an objective only records the baseline (there is no
 * earlier published value to cross from).
 */
export async function publishSloBudget(deps: {
  handle: EntityHandle<SloEntityState>;
  service: SloService;
  objectiveId: string;
  computeLiveBudget: (args: { objectiveId: string }) => Promise<LiveSloBudget | undefined>;
  serialize: SloEntitySerializer;
  /**
   * Called after every published evaluation (the baseline one included), e.g.
   * to report the objective's "SLO breached" problem.
   */
  onPublished?: (args: PublishedSloBudget) => Promise<void>;
}): Promise<void> {
  const { handle, service, objectiveId, computeLiveBudget, serialize, onPublished } = deps;
  const evaluatedAt = new Date();
  const live = await computeLiveBudget({ objectiveId });
  if (live === undefined) return;
  const { budgetRemainingPercent, availability } = live;

  const published = await service.getBudgetEvaluations([objectiveId]);
  if (!published.has(objectiveId)) {
    await service.publishBudgetEvaluation({
      objectiveId,
      budgetRemainingPercent,
      evaluatedAt,
    });
    await onPublished?.({ objectiveId, budgetRemainingPercent, availability, evaluatedAt });
    return;
  }

  await serialize({
    objectiveId,
    fn: () =>
      handle.mutate({
        id: objectiveId,
        apply: async () => {
          await service.publishBudgetEvaluation({
            objectiveId,
            budgetRemainingPercent,
            evaluatedAt,
          });
          const next = await readPublishedSloEntityState({
            service,
            objectiveId,
          });
          if (!next) {
            throw new Error(`SLO objective ${objectiveId} no longer exists`);
          }
          return next;
        },
      }),
  });
  await onPublished?.({ objectiveId, budgetRemainingPercent, availability, evaluatedAt });
}

/**
 * Build the engine's budget writer: the downtime write runs first (its
 * failure propagates to the caller's own error path), then the objective's
 * budget is re-evaluated and published through {@link publishSloBudget}. A
 * failure of the publish is routed to `onError` and swallowed: the downtime
 * table is the source of truth and reactivity must never break downtime
 * bookkeeping.
 */
export function createSloBudgetWriter(deps: {
  getHandle: () => EntityHandle<SloEntityState> | undefined;
  service: SloService;
  computeLiveBudget: (args: { objectiveId: string }) => Promise<LiveSloBudget | undefined>;
  serialize: SloEntitySerializer;
  onPublished?: (args: PublishedSloBudget) => Promise<void>;
  onError?: (error: unknown) => void;
}): {
  /** The engine's budget writer (`SloEngine.setBudgetWriter`). */
  write: (args: {
    objectiveId: string;
    write: () => Promise<void>;
  }) => Promise<void>;
  /** Re-evaluate and publish without a downtime write (periodic job). */
  publish: (args: { objectiveId: string }) => Promise<void>;
} {
  const { getHandle, onError } = deps;
  const publish = async ({ objectiveId }: { objectiveId: string }) => {
    const handle = getHandle();
    if (!handle) return;
    try {
      await publishSloBudget({ ...deps, handle, objectiveId });
    } catch (error) {
      onError?.(error);
    }
  };
  return {
    write: async ({ objectiveId, write }) => {
      await write();
      await publish({ objectiveId });
    },
    publish,
  };
}

/**
 * The periodic repair and re-evaluation of all SLOs.
 *
 * First every objective is brought in line with the live health, which records
 * a downtime (or its end) whose event never arrived. Then the budget is
 * re-evaluated where it moves without a write: it falls with the clock while a
 * downtime is open, and it comes back as old downtime leaves the period of a
 * missed SLO. One objective's failure never stops the others.
 */
export async function reconcileSloObjectives(deps: {
  service: Pick<
    SloService,
    "listObjectives" | "listObjectiveIdsWithOpenDowntime" | "listExhaustedObjectiveIds"
  >;
  engine: Pick<SloEngine, "reconcileObjective">;
  publish: (args: { objectiveId: string }) => Promise<void>;
  onError?: (args: { objectiveId: string; error: unknown }) => void;
}): Promise<{ evaluated: number }> {
  const { service, engine, publish, onError } = deps;
  for (const objective of await service.listObjectives()) {
    try {
      await engine.reconcileObjective({ objective });
    } catch (error) {
      onError?.({ objectiveId: objective.id, error });
    }
  }

  const objectiveIds = new Set([
    ...(await service.listObjectiveIdsWithOpenDowntime()),
    ...(await service.listExhaustedObjectiveIds()),
  ]);
  for (const objectiveId of objectiveIds) {
    try {
      await publish({ objectiveId });
    } catch (error) {
      onError?.({ objectiveId, error });
    }
  }
  return { evaluated: objectiveIds.size };
}
