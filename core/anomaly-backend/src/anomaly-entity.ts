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
 * `handle.remove`. `read` resolves from the shared `anomalies` table, so it
 * returns the same answer on every pod (state-and-scale).
 */
import { z } from "zod";
import { inArray } from "drizzle-orm";
import { entityKind } from "@checkstack/common";
import type { Logger, SafeDatabase } from "@checkstack/backend-api";
import {
  defineEntityType,
  type EntityHandle,
  type EntityRead,
} from "@checkstack/automation-backend";
import * as schema from "./schema";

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
}: {
  db: SafeDatabase<typeof schema>;
  ids: ReadonlyArray<string>;
}): Promise<Record<string, AnomalyEntityState>> {
  if (ids.length === 0) return {};
  const rows = await db
    .select()
    .from(schema.anomalies)
    .where(inArray(schema.anomalies.id, [...new Set(ids)]));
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
 * Routes the anomaly writes that change the reactive state through the
 * entity. `apply` performs the plugin's real table write.
 */
export interface AnomalyEntityWriter {
  /** An insert or update of row `id`. */
  write(input: { id: string; apply: () => Promise<void> }): Promise<void>;
  /** The deletion of row `id` (a cleared suspicion). */
  remove(input: { id: string; apply: () => Promise<void> }): Promise<void>;
}

/** No entity bound (tests, standalone use): run the write directly. */
export const directAnomalyEntityWriter: AnomalyEntityWriter = {
  write: ({ apply }) => apply(),
  remove: ({ apply }) => apply(),
};

/**
 * Build the writer over a bound `anomaly` entity handle.
 *
 * Failure handling: a failure BEFORE the durable write committed propagates
 * (the detector's own error path runs); a failure AFTER it (reading the new
 * view, appending transitions, emitting) is logged and swallowed, because the
 * `anomalies` table is the source of truth and reactivity must never break
 * detection.
 */
export function createAnomalyEntityWriter({
  getHandle,
  db,
  logger,
}: {
  getHandle: () => EntityHandle<AnomalyEntityState> | undefined;
  db: SafeDatabase<typeof schema>;
  logger: Pick<Logger, "warn">;
}): AnomalyEntityWriter {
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
    write: async ({ id, apply }) => {
      const handle = getHandle();
      if (!handle) return apply();
      await guard({
        id,
        run: async (markWritten) => {
          await handle.mutate({
            id,
            apply: async () => {
              await apply();
              markWritten();
              const states = await readAnomalyEntityStates({ db, ids: [id] });
              const state = states[id];
              if (!state) {
                throw new Error(`Anomaly ${id} does not exist after its write`);
              }
              return state;
            },
          });
        },
      });
    },
    remove: async ({ id, apply }) => {
      const handle = getHandle();
      if (!handle) return apply();
      await guard({
        id,
        run: async (markWritten) => {
          await handle.remove({
            id,
            apply: async () => {
              await apply();
              markWritten();
            },
          });
        },
      });
    },
  };
}
