/**
 * Drizzle-backed durable scope, ownership and heartbeat of runs.
 *
 * Scope snapshots are written after every successful step so a future process
 * can continue the run where the prior one left off.
 *
 * Ownership is a lease on the state row: an execution holds the run with a
 * random `owner` token and renews `last_heartbeat_at` while it works, also
 * during one long step. A run whose lease went cold belonged to a process that
 * died, and may be taken over. A lease row is used instead of an advisory lock
 * because a run can take minutes: a lock would keep one of the few connections
 * of the lock pool busy (and its session is ended when it idles too long).
 */
import { and, eq, exists, inArray, isNull, lt, notExists, or, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";

import {
  automationRunState,
  automationRuns,
  automationWaitLocks,
} from "../schema";
import type { RunSecretRegistry } from "./run-secret-registry";

/** Heartbeat age above which the execution of a run is considered dead. */
export const RUN_STALE_AFTER_MS = 60_000;

type Scope = Record<string, unknown>;

export interface RunStateSnapshot {
  /** The scope outside every `repeat` iteration. */
  scopeSnapshot: Scope;
  /** The scope of each `repeat` iteration in progress, by its sequence path. */
  iterationScopes: Record<string, Scope>;
  lastActionPath: string | null;
  owner: string | null;
  lastHeartbeatAt: Date;
}

export interface RunStateStore {
  load(runId: string): Promise<RunStateSnapshot | undefined>;

  /** Drop the state row, once the run has ended. */
  clear(runId: string): Promise<void>;

  /**
   * Take ownership of a run that is in `status`. False when another execution
   * owns it (or the status is another one).
   *
   * A `waiting` run is free unless an owner is alive. A `running` run is only
   * ever taken from an owner whose heartbeat is older than `staleBefore`.
   */
  claim(input: {
    runId: string;
    owner: string;
    status: "running" | "waiting";
    staleBefore: Date;
  }): Promise<boolean>;

  /** Renew the lease. False when the run was canceled or taken over. */
  renew(input: { runId: string; owner: string }): Promise<boolean>;

  /** Give the run up, so a wake can claim it. */
  release(input: { runId: string; owner: string }): Promise<void>;

  /**
   * Store where the execution is. False when it does not own the run anymore;
   * the row of a canceled run is never created again.
   *
   * `lastActionPath` is the most recently completed action; omitted, the stored
   * one stays.
   */
  checkpoint(input: {
    runId: string;
    owner: string;
    scopeSnapshot: Scope;
    iterationScopes: Record<string, Scope>;
    lastActionPath?: string;
  }): Promise<boolean>;

  /**
   * Runs whose execution ended without saying so, the oldest first: `running`
   * with a heartbeat older than `threshold` (or without state), and `waiting`
   * with nothing left that could wake them.
   */
  findStalledRunIds(threshold: Date): Promise<string[]>;
}

type Schema = {
  automationRunState: typeof automationRunState;
  automationRuns: typeof automationRuns;
  automationWaitLocks: typeof automationWaitLocks;
};

const ownedBy = ({ runId, owner }: { runId: string; owner: string }) =>
  and(eq(automationRunState.runId, runId), eq(automationRunState.owner, owner));

export function createRunStateStore(
  db: SafeDatabase<Schema>,
  /**
   * Run-scoped secret values accumulated during dispatch. When provided, the
   * persisted scopes are masked (by value) BEFORE the write, so a resolved
   * credential in `scope.variables` / `scope.artifacts` can't reach a replay
   * reader. The registry is in-memory and gone by replay time, so persist-time
   * is the only place masking can happen. Optional so tests degrade to none.
   */
  secretRegistry?: RunSecretRegistry,
): RunStateStore {
  return {
    async load(runId) {
      const [row] = await db
        .select()
        .from(automationRunState)
        .where(eq(automationRunState.runId, runId))
        .limit(1);
      if (!row) return;
      return {
        scopeSnapshot: row.scopeSnapshot,
        iterationScopes: row.iterationScopes ?? {},
        lastActionPath: row.lastActionPath,
        owner: row.owner,
        lastHeartbeatAt: row.lastHeartbeatAt,
      };
    },

    async clear(runId) {
      await db
        .delete(automationRunState)
        .where(eq(automationRunState.runId, runId));
    },

    async claim({ runId, owner, status, staleBefore }) {
      const cold = lt(automationRunState.lastHeartbeatAt, staleBefore);
      const claimed = await db
        .update(automationRunState)
        .set({ owner, lastHeartbeatAt: new Date() })
        .where(
          and(
            eq(automationRunState.runId, runId),
            status === "waiting" ? or(isNull(automationRunState.owner), cold) : cold,
            exists(
              db
                .select({ one: sql`1` })
                .from(automationRuns)
                .where(
                  and(
                    eq(automationRuns.id, automationRunState.runId),
                    eq(automationRuns.status, status),
                  ),
                ),
            ),
          ),
        )
        .returning({ runId: automationRunState.runId });
      return claimed.length > 0;
    },

    async renew({ runId, owner }) {
      const renewed = await db
        .update(automationRunState)
        .set({ lastHeartbeatAt: new Date() })
        .where(ownedBy({ runId, owner }))
        .returning({ runId: automationRunState.runId });
      return renewed.length > 0;
    },

    async release({ runId, owner }) {
      await db
        .update(automationRunState)
        .set({ owner: null })
        .where(ownedBy({ runId, owner }));
    },

    async checkpoint({
      runId,
      owner,
      scopeSnapshot,
      iterationScopes,
      lastActionPath,
    }) {
      const now = new Date();
      const stored = await db
        .update(automationRunState)
        .set({
          scopeSnapshot: maskScope({ secretRegistry, runId, scope: scopeSnapshot }),
          iterationScopes: Object.fromEntries(
            Object.entries(iterationScopes).map(([path, scope]) => [
              path,
              maskScope({ secretRegistry, runId, scope }),
            ]),
          ),
          lastHeartbeatAt: now,
          updatedAt: now,
          ...(lastActionPath === undefined ? {} : { lastActionPath }),
        })
        .where(ownedBy({ runId, owner }))
        .returning({ runId: automationRunState.runId });
      return stored.length > 0;
    },

    async findStalledRunIds(threshold) {
      const lastSign = sql`coalesce(${automationRunState.lastHeartbeatAt}, ${automationRuns.startedAt})`;
      const rows = await db
        .select({ runId: automationRuns.id })
        .from(automationRuns)
        .leftJoin(
          automationRunState,
          eq(automationRunState.runId, automationRuns.id),
        )
        .where(
          and(
            inArray(automationRuns.status, ["running", "waiting"]),
            sql`${lastSign} < ${sql.param(threshold, automationRunState.lastHeartbeatAt)}`,
            or(
              eq(automationRuns.status, "running"),
              notExists(
                db
                  .select({ one: sql`1` })
                  .from(automationWaitLocks)
                  .where(eq(automationWaitLocks.runId, automationRuns.id)),
              ),
            ),
          ),
        )
        .orderBy(lastSign);
      return rows.map((r) => r.runId);
    },
  };
}

function maskScope({
  secretRegistry,
  runId,
  scope,
}: {
  secretRegistry: RunSecretRegistry | undefined;
  runId: string;
  scope: Scope;
}): Scope {
  return (secretRegistry?.maskDeep(runId, scope) ?? scope) as Scope;
}
