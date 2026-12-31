import { and, eq, isNull, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { PushSlice } from "@checkstack/healthcheck-backend-api";
import { pushEndpoints, type PushEndpointRow } from "./schema";
import * as schema from "./schema";
import type { PushObservation } from "./observation";

type Db = SafeDatabase<typeof schema>;

/**
 * How long a claim stays exclusive. A claim that is neither recorded-and-advanced
 * nor given back within it belongs to a pod that died: it is reclaimed. Far
 * longer than a record takes, and a late original is harmless because the
 * missed run carries an idempotency key.
 */
export const CLAIM_LEASE_SECONDS = 120;

/** A row claimed by the sweeper: a deadline that passed without a ping. */
export interface ClaimedMiss {
  id: string;
  slice: PushSlice;
  /** The deadline that was missed (what the missed run is stamped at). */
  deadline: Date;
  /** Set when a run had started and never finished. */
  lastStartAt: Date | null;
}

/** `slice = this slice` for the (nullable) environment column. */
function sliceWhere({ slice }: { slice: PushSlice }) {
  return and(
    eq(pushEndpoints.configurationId, slice.configurationId),
    eq(pushEndpoints.systemId, slice.systemId),
    slice.environmentId === null
      ? isNull(pushEndpoints.environmentId)
      : eq(pushEndpoints.environmentId, slice.environmentId),
  );
}

export function rowSlice({ row }: { row: PushEndpointRow }): PushSlice {
  return {
    configurationId: row.configurationId,
    systemId: row.systemId,
    environmentId: row.environmentId,
  };
}

/**
 * All persistence of push endpoints. Every method is one statement (or one
 * short transaction) against shared Postgres, so any pod gives the same answer
 * and any number of sweepers cannot double-record a miss.
 */
export function createEndpointStore({ db }: { db: Db }) {
  return {
    /** The database clock. Deadlines are set AND compared on it, so pod clock skew never matters. */
    async dbNow(): Promise<Date> {
      const result = await db.execute(sql`SELECT now() AS now`);
      const value = (result.rows[0] as { now: Date | string } | undefined)?.now;
      return new Date(value ?? Date.now());
    },

    /** The endpoint a token hash resolves to (one indexed lookup). */
    async findByTokenHash({
      tokenHash,
    }: {
      tokenHash: string;
    }): Promise<PushEndpointRow | undefined> {
      const [row] = await db
        .select()
        .from(pushEndpoints)
        .where(eq(pushEndpoints.tokenHash, tokenHash));
      return row;
    },

    async listForAssignment({
      configurationId,
      systemId,
    }: {
      configurationId: string;
      systemId: string;
    }): Promise<PushEndpointRow[]> {
      return db
        .select()
        .from(pushEndpoints)
        .where(
          and(
            eq(pushEndpoints.configurationId, configurationId),
            eq(pushEndpoints.systemId, systemId),
          ),
        );
    },

    async find({ slice }: { slice: PushSlice }): Promise<PushEndpointRow | undefined> {
      const [row] = await db.select().from(pushEndpoints).where(sliceWhere({ slice }));
      return row;
    },

    /**
     * Create the slice's endpoint. Returns `false` when it already has one
     * (the unique slice index decides, so two concurrent creates cannot both
     * win).
     */
    async create({
      slice,
      tokenHash,
      deadline,
    }: {
      slice: PushSlice;
      tokenHash: string;
      /** `null`: waiting for the first ping, nothing is overdue yet. */
      deadline: Date | null;
    }): Promise<boolean> {
      const inserted = await db
        .insert(pushEndpoints)
        .values({
          configurationId: slice.configurationId,
          systemId: slice.systemId,
          environmentId: slice.environmentId,
          tokenHash,
          nextDeadline: deadline,
        })
        .onConflictDoNothing()
        .returning({ id: pushEndpoints.id });
      return inserted.length > 0;
    },

    /** Replace the token hash. The old token stops working at once. */
    async rotate({
      slice,
      tokenHash,
    }: {
      slice: PushSlice;
      tokenHash: string;
    }): Promise<boolean> {
      const updated = await db
        .update(pushEndpoints)
        .set({
          tokenHash,
          tokenCreatedAt: sql`now()`,
          updatedAt: sql`now()`,
        })
        .where(sliceWhere({ slice }))
        .returning({ id: pushEndpoints.id });
      return updated.length > 0;
    },

    async remove({ slice }: { slice: PushSlice }): Promise<void> {
      await db.delete(pushEndpoints).where(sliceWhere({ slice }));
    },

    /** Drop every endpoint of a system (the system was deleted). */
    async removeBySystem({ systemId }: { systemId: string }): Promise<void> {
      await db.delete(pushEndpoints).where(eq(pushEndpoints.systemId, systemId));
    },

    async removeById({ id }: { id: string }): Promise<void> {
      await db.delete(pushEndpoints).where(eq(pushEndpoints.id, id));
    },

    /** A finish ping was accepted: clear the start, set the new deadline. */
    async applyFinish({
      id,
      observation,
      at,
      nextDeadline,
    }: {
      id: string;
      observation: PushObservation;
      at: Date;
      nextDeadline: Date;
    }): Promise<void> {
      await db
        .update(pushEndpoints)
        .set({
          lastPingAt: at,
          lastPingStatus: observation.status,
          lastPing: observation,
          lastStartAt: null,
          nextDeadline,
          updatedAt: sql`now()`,
        })
        .where(eq(pushEndpoints.id, id));
    },

    /**
     * A start ping: remember it, and (when runs are watched) expect the finish
     * by `finishBy`. A run that started before and never finished keeps its own
     * deadline: a job that starts more often than its longest run would
     * otherwise push the deadline out for ever, and its crash go unnoticed.
     */
    async applyStart({
      id,
      at,
      finishBy,
    }: {
      id: string;
      at: Date;
      finishBy: Date | undefined;
    }): Promise<void> {
      await db
        .update(pushEndpoints)
        .set({
          lastStartAt: at,
          ...(finishBy
            ? {
                nextDeadline: sql`
                  CASE WHEN ${pushEndpoints.lastStartAt} IS NULL
                    THEN ${sql.param(finishBy, pushEndpoints.nextDeadline)}::timestamptz
                    ELSE LEAST(${pushEndpoints.nextDeadline}, ${sql.param(finishBy, pushEndpoints.nextDeadline)}::timestamptz) END
                `,
              }
            : {}),
          updatedAt: sql`now()`,
        })
        .where(eq(pushEndpoints.id, id));
    },

    async listForConfiguration({
      configurationId,
    }: {
      configurationId: string;
    }): Promise<PushEndpointRow[]> {
      return db
        .select()
        .from(pushEndpoints)
        .where(eq(pushEndpoints.configurationId, configurationId));
    },

    /** Replace a pending deadline, unless a ping or a sweep moved it meanwhile. */
    async moveDeadline({
      id,
      from,
      to,
    }: {
      id: string;
      from: Date | null;
      to: Date | null;
    }): Promise<void> {
      await db
        .update(pushEndpoints)
        .set({ nextDeadline: to, updatedAt: sql`now()` })
        .where(
          and(
            eq(pushEndpoints.id, id),
            from === null
              ? isNull(pushEndpoints.nextDeadline)
              : eq(pushEndpoints.nextDeadline, from),
          ),
        );
    },

    /**
     * Atomically claim up to `limit` endpoints whose deadline passed and whose
     * miss was not recorded yet. ONE statement, decided on the database clock
     * (`statement_timestamp()`: the same instant as `now()` for a single
     * statement, and the columns are `timestamptz`, so there is no zone
     * conversion; the repo's "no `now()` comparison" guard is about naive
     * timestamp columns):
     * `missed_for IS DISTINCT FROM next_deadline` is the "this deadline is
     * still open" test and the UPDATE closes it, so a row is returned to
     * exactly one sweeper no matter how many pods sweep at once (a competing
     * sweeper skips locked rows, or re-reads the row after the winner commits
     * and no longer matches).
     */
    async claimDue({ limit }: { limit: number }): Promise<ClaimedMiss[]> {
      const result = await db.execute(sql`
        UPDATE push_endpoints AS e
        SET missed_for = e.next_deadline, claimed_at = statement_timestamp(), updated_at = now()
        WHERE e.id IN (
          SELECT id FROM push_endpoints
          WHERE next_deadline < statement_timestamp()
            AND (missed_for IS DISTINCT FROM next_deadline
                 OR claimed_at < statement_timestamp() - make_interval(secs => ${CLAIM_LEASE_SECONDS}))
          ORDER BY next_deadline
          LIMIT ${limit}
          FOR UPDATE SKIP LOCKED
        )
        AND e.next_deadline < statement_timestamp()
        AND (e.missed_for IS DISTINCT FROM e.next_deadline
             OR e.claimed_at < statement_timestamp() - make_interval(secs => ${CLAIM_LEASE_SECONDS}))
        RETURNING e.id, e.configuration_id, e.system_id, e.environment_id,
                  e.next_deadline, e.last_start_at
      `);
      return result.rows.map((raw) => {
        const row = raw as {
          id: string;
          configuration_id: string;
          system_id: string;
          environment_id: string | null;
          next_deadline: Date | string;
          last_start_at: Date | string | null;
        };
        return {
          id: row.id,
          slice: {
            configurationId: row.configuration_id,
            systemId: row.system_id,
            environmentId: row.environment_id,
          },
          deadline: new Date(row.next_deadline),
          lastStartAt: row.last_start_at ? new Date(row.last_start_at) : null,
        };
      });
    },

    /**
     * Give a claim back (recording the miss failed): the next sweep retries.
     * Only if nothing moved the deadline meanwhile.
     */
    async unclaim({ id, deadline }: { id: string; deadline: Date }): Promise<void> {
      await db
        .update(pushEndpoints)
        .set({ missedFor: null, claimedAt: null })
        .where(
          and(
            eq(pushEndpoints.id, id),
            eq(pushEndpoints.nextDeadline, deadline),
            eq(pushEndpoints.missedFor, deadline),
          ),
        );
    },

    /**
     * After a miss, move to the next window. Compare-and-set on the missed
     * deadline: a ping that arrived meanwhile already set a fresh one, and
     * this leaves it alone.
     */
    async advanceAfterMiss({
      id,
      fromDeadline,
      nextDeadline,
    }: {
      id: string;
      fromDeadline: Date;
      nextDeadline: Date;
    }): Promise<void> {
      await db
        .update(pushEndpoints)
        .set({ nextDeadline, lastStartAt: null, claimedAt: null, updatedAt: sql`now()` })
        .where(
          and(eq(pushEndpoints.id, id), eq(pushEndpoints.nextDeadline, fromDeadline)),
        );
    },
  };
}

export type EndpointStore = ReturnType<typeof createEndpointStore>;
