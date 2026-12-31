/**
 * The reactive `anomaly` entity.
 *
 * PLUGIN-BACKED (Model B): the `anomalies` table IS the current-state storage.
 * One entity per anomaly row (id = the row's uuid). The reactive subset is the
 * part an automation reasons about: which system / environment / signal it is
 * on, its lifecycle `state`, whether it is `active` (open and not suppressed)
 * and its `severity` (`suspicious` until confirmed, then `confirmed`). The
 * per-run bookkeeping (observed value, deviation, suspicious run count, the
 * rolling self-resolution window) is NOT part of the entity: it changes on
 * every run and would flood the transition log, so writes that only touch it
 * stay plain table writes.
 *
 * Every write that changes the reactive subset goes through
 * {@link AnomalyEntityWriter}: a row insert or update via `handle.mutate`
 * (snapshot prev, run the durable write, diff, append transitions, emit
 * `ENTITY_CHANGED`) and the deletion of a cleared suspicion via
 * `handle.remove`. The writer also owns the `anomaly.anomaly.detected|cleared`
 * outbox hooks: it runs the table write in ONE transaction, derives the
 * transition from the row's state before and after the write, and records the
 * hook through that same transaction (see {@link createAnomalyEntityWriter}). `read` resolves from the shared `anomalies` table, so it
 * returns the same answer on every pod (state-and-scale).
 */
import { z } from "zod";
import { inArray } from "drizzle-orm";
import { entityKind } from "@checkstack/common";
import { catalogAccess } from "@checkstack/catalog-common";
import type {
  EmitHookFn,
  SafeDatabase,
  ScopedQueryRunner,
} from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { anomalyAccess, anomalyHooks } from "@checkstack/anomaly-common";
import {
  defineEntityType,
  type EntityHandle,
  type EntityRead,
} from "@checkstack/automation-backend-api";
import * as schema from "./schema";
import { anomalyHookOf } from "./anomaly-hooks";

/** Entity kind id of one anomaly row. */
export const ANOMALY_ENTITY_KIND = entityKind("anomaly");

export const AnomalySeverityEnum = z.enum(["suspicious", "confirmed"]);
export type AnomalySeverity = z.infer<typeof AnomalySeverityEnum>;

export const AnomalyEntityStateSchema = z.object({
  systemId: z.string(),
  /** null = the env-less slice. */
  environmentId: z.string().nullable(),
  configurationId: z.string(),
  /** The result field the anomaly is on, e.g. `collectors.http.latencyMs`. */
  signal: z.string(),
  kind: z.enum(["spike", "drift"]),
  state: z.enum(["suspicious", "anomaly", "recovered"]),
  /** Open (not recovered) and not suppressed. */
  active: z.boolean(),
  suppressed: z.boolean(),
  severity: AnomalySeverityEnum,
  /** ISO timestamp the anomaly started (first suspicious run). */
  startedAt: z.string(),
  /** ISO timestamp it was confirmed; null while only suspicious. */
  confirmedAt: z.string().nullable(),
});

export type AnomalyEntityState = z.infer<typeof AnomalyEntityStateSchema>;

/** The reactive `anomaly` entity: its kind and state schema. */
export const anomalyEntity = defineEntityType({
  kind: ANOMALY_ENTITY_KIND,
  state: AnomalyEntityStateSchema,
  readRequires: ({ state }) => [
    { rule: catalogAccess.system.read, ids: [state.systemId] },
    { rule: anomalyAccess.feed.read, ids: [state.systemId], globalRule: true },
  ],
});

type AnomalyRow = typeof schema.anomalies.$inferSelect;

/** Project an `anomalies` row onto the reactive state. */
export function toAnomalyEntityState(row: AnomalyRow): AnomalyEntityState {
  const suppressed = row.suppressedAt !== null;
  return {
    systemId: row.systemId,
    environmentId: row.environmentId ?? null,
    configurationId: row.configurationId,
    signal: row.fieldPath,
    kind: row.kind,
    state: row.state,
    active: row.state !== "recovered" && !suppressed,
    suppressed,
    severity:
      row.state === "anomaly" || row.confirmedAt !== null
        ? "confirmed"
        : "suspicious",
    startedAt: row.startedAt.toISOString(),
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
  };
}

/** Batched read of the reactive state from the shared `anomalies` table. */
export async function readAnomalyEntityStates({
  db,
  ids,
  lock = false,
}: {
  db: ScopedQueryRunner<typeof schema>;
  ids: ReadonlyArray<string>;
  /** Lock the rows (`FOR UPDATE`) so a concurrent writer serializes behind this transaction. */
  lock?: boolean;
}): Promise<Record<string, AnomalyEntityState>> {
  if (ids.length === 0) return {};
  const query = db
    .select()
    .from(schema.anomalies)
    .where(inArray(schema.anomalies.id, [...new Set(ids)]));
  const rows = await (lock ? query.for("update") : query);
  const out: Record<string, AnomalyEntityState> = {};
  for (const row of rows) out[row.id] = toAnomalyEntityState(row);
  return out;
}

export function createAnomalyEntityRead({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): EntityRead<AnomalyEntityState> {
  return (ids) => readAnomalyEntityStates({ db, ids });
}

/**
 * The handle a table write runs on: inside the writer's transaction (so the
 * write and the hook it announces commit together), or the plain db for the
 * direct writer. Run EVERY statement of `apply` on it, never on the outer db.
 */
export type AnomalyWriteRunner = ScopedQueryRunner<typeof schema>;

/**
 * Routes the anomaly writes that change the reactive state through the
 * entity. `apply` performs the plugin's real table write on the given `tx`.
 */
export interface AnomalyEntityWriter {
  /** An insert or update of row `id`. */
  write(input: {
    id: string;
    apply: (args: { tx: AnomalyWriteRunner }) => Promise<void>;
  }): Promise<void>;
  /** The deletion of row `id` (a cleared suspicion). */
  remove(input: {
    id: string;
    apply: (args: { tx: AnomalyWriteRunner }) => Promise<void>;
  }): Promise<void>;
}

/**
 * No entity bound (tests, standalone use): run the write directly on `db`,
 * with no transaction and no hooks.
 */
export function createDirectAnomalyEntityWriter({
  db,
}: {
  db: AnomalyWriteRunner;
}): AnomalyEntityWriter {
  return {
    write: ({ apply }) => apply({ tx: db }),
    remove: ({ apply }) => apply({ tx: db }),
  };
}

/** The writer plus the late binding of the hook emitter (ready after init). */
export interface BoundAnomalyEntityWriter extends AnomalyEntityWriter {
  /** Bind the hook emitter once plugins are ready; before it, writes announce no hooks. */
  bindEmitHook(emitHook: EmitHookFn): void;
}

/**
 * Build the writer over a bound `anomaly` entity handle.
 *
 * Atomic hooks: each write runs in ONE `db.transaction`. Inside it the writer
 * reads the row's state (locked `FOR UPDATE`), runs `apply` on the `tx`, reads
 * the state again, derives `anomaly.anomaly.detected|cleared` from the two
 * snapshots with {@link anomalyHookOf} and records the outbox hook through the
 * same `tx`. The write and its hook therefore commit or roll back together,
 * there is exactly one emission per transition, and a failing emit fails the
 * write (it is not swallowed).
 *
 * Failure handling of the ENTITY bookkeeping: a failure BEFORE the durable
 * write committed propagates (the detector's own error path runs); a failure
 * AFTER it (appending transitions, emitting `ENTITY_CHANGED`) is logged and
 * swallowed, because the `anomalies` table is the source of truth and
 * reactivity must never break detection.
 */
export function createAnomalyEntityWriter({
  getHandle,
  db,
  logger,
}: {
  getHandle: () => EntityHandle<AnomalyEntityState> | undefined;
  db: SafeDatabase<typeof schema>;
  logger: Pick<Logger, "warn">;
}): BoundAnomalyEntityWriter {
  let emitHook: EmitHookFn | undefined;

  /**
   * The table write plus its hook, in one transaction. Resolves with the row's
   * state after the write (undefined when the row is gone).
   */
  const writeAtomically = async ({
    id,
    apply,
    needsNext,
  }: {
    id: string;
    apply: (args: { tx: AnomalyWriteRunner }) => Promise<void>;
    needsNext: boolean;
  }): Promise<AnomalyEntityState | undefined> =>
    db.transaction(async (tx) => {
      const announce = emitHook;
      const before = announce
        ? await readAnomalyEntityStates({ db: tx, ids: [id], lock: true })
        : {};
      const prev = before[id];
      await apply({ tx });
      const after =
        announce || needsNext
          ? await readAnomalyEntityStates({ db: tx, ids: [id] })
          : {};
      const next = after[id];
      if (announce) {
        const hook = anomalyHookOf({
          change: {
            id,
            prev: prev ?? null,
            next: next ?? null,
            occurredAt: new Date().toISOString(),
          },
        });
        if (hook) {
          await announce({
            hook:
              hook.event === "detected"
                ? anomalyHooks.detected
                : anomalyHooks.cleared,
            payload: hook.payload,
            tx,
          });
        }
      }
      return next;
    });

  const guard = async ({
    id,
    run,
  }: {
    id: string;
    run: (markWritten: () => void) => Promise<void>;
  }): Promise<void> => {
    let written = false;
    try {
      await run(() => {
        written = true;
      });
    } catch (error) {
      if (!written) throw error;
      logger.warn(
        `Anomaly ${id}: the table write succeeded but the anomaly entity could not be updated`,
        { error },
      );
    }
  };

  return {
    bindEmitHook: (fn) => {
      emitHook = fn;
    },
    write: async ({ id, apply }) => {
      const handle = getHandle();
      if (!handle) {
        await writeAtomically({ id, apply, needsNext: false });
        return;
      }
      await guard({
        id,
        run: async (markWritten) => {
          await handle.mutate({
            id,
            apply: async () => {
              const state = await writeAtomically({ id, apply, needsNext: true });
              markWritten();
              if (!state) {
                throw new Error("The anomaly does not exist after its write", {
          cause: { anomalyId: id },
        });
              }
              return state;
            },
          });
        },
      });
    },
    remove: async ({ id, apply }) => {
      const handle = getHandle();
      if (!handle) {
        await writeAtomically({ id, apply, needsNext: false });
        return;
      }
      await guard({
        id,
        run: async (markWritten) => {
          await handle.remove({
            id,
            apply: async () => {
              await writeAtomically({ id, apply, needsNext: false });
              markWritten();
            },
          });
        },
      });
    },
  };
}
