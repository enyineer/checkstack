import { resolveText } from "@checkstack/common";
import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { extractErrorMessage } from "@checkstack/common";
import { OUTWARD_STALE_AFTER_SECONDS, isStale } from "@checkstack/backend-api";
import {
  gateRules,
  problemTriggerEventOf,
  type ProblemEventType,
  type ProblemMessage,
  type ProblemTriggerEvent,
  type ProblemTriggerPayload,
} from "@checkstack/problems-common";
import * as schema from "./schema";
import type { ProblemsDb } from "./store";
import { LINK_HOOK_EVENT_TYPES, rowToSnapshot } from "./store";
import type { RawProblemSnapshot } from "./registry";
import { flapSummary } from "./lifecycle";
import type { ProblemsRegistry } from "./registry";

/** A claimed outbox row. */
export interface ClaimedOutboxRow {
  id: number;
  problemId: string;
  seq: number;
  eventType: ProblemEventType;
  message: ProblemMessage | null;
  attempts: number;
  /** When the event happened. */
  createdAt: Date;
}

/** How long "it is over" is still worth saying: people were told it was not. */
const RECOVERED_STALE_AFTER_SECONDS = 24 * 60 * 60;
/** How often an old row of an open problem waits for fresh evidence. */
const MAX_DEFERRALS = 6;
const DEFER_MS = 5 * 60_000;

/**
 * What to do with a row that waited (no instance ran, or an old release left it
 * behind). Nobody is told about something that is long over. But a problem that
 * is STILL there is current news, however old its row: it is sent as soon as its
 * source reported it again, which proves it is.
 */
export function fateOfRow({
  row,
  problem,
  now,
}: {
  row: Pick<ClaimedOutboxRow, "message" | "createdAt" | "attempts">;
  problem: { state: string; lastBadAt: Date };
  now: Date;
}): "send" | "defer" | "drop" {
  const fresh = (since: Date, staleAfterSeconds: number) =>
    !isStale({ since, staleAfterSeconds, now });
  if (
    fresh(
      row.createdAt,
      row.message === "recovered"
        ? RECOVERED_STALE_AFTER_SECONDS
        : OUTWARD_STALE_AFTER_SECONDS,
    )
  ) {
    return "send";
  }
  if (problem.state === "closed" || row.message === "recovered") return "drop";
  if (fresh(problem.lastBadAt, OUTWARD_STALE_AFTER_SECONDS)) return "send";
  return row.attempts <= MAX_DEFERRALS ? "defer" : "drop";
}

/** After this many failed attempts a row is given up (stamped with its error). */
export const MAX_OUTBOX_ATTEMPTS = 10;

/** The idempotency key of one outbox row (stable across retries and pods). */
export function outboxIdempotencyKey({ problemId, seq }: { problemId: string; seq: number }): string {
  return `problem:${problemId}:${seq}`;
}

export function createOutboxStore({ db }: { db: ProblemsDb }) {
  const o = schema.problemOutbox;
  return {
    /**
     * Claim due rows with `FOR UPDATE SKIP LOCKED` and a lease: concurrent
     * dispatchers (any pod) never take the same row, and a row whose holder
     * crashed is taken again once its lease expired. Only the OLDEST pending
     * row of each problem is claimable, so one problem's messages go out in
     * order.
     */
    async claim({
      now,
      leaseMs,
      limit,
    }: {
      now: Date;
      leaseMs: number;
      limit: number;
    }): Promise<ClaimedOutboxRow[]> {
      const earlier = sql`
        NOT EXISTS (
                SELECT 1 FROM ${o} AS prior
                WHERE prior.problem_id = ${o.problemId}
                  AND prior.dispatched_at IS NULL
                  AND prior.seq < ${o.seq}
              )
      `;
      const due = db
        .select({ id: o.id })
        .from(o)
        .where(
          and(
            isNull(o.dispatchedAt),
            or(isNull(o.claimedUntil), lt(o.claimedUntil, now)),
            earlier,
          ),
        )
        .orderBy(asc(o.id))
        .limit(limit)
        .for("update", { skipLocked: true });
      const rows = await db
        .update(o)
        .set({
          claimedUntil: new Date(now.getTime() + leaseMs),
          attempts: sql`${o.attempts} + 1`,
        })
        .where(inArray(o.id, due))
        .returning();
      return rows
        .map((row) => ({
          id: row.id,
          problemId: row.problemId,
          seq: row.seq,
          eventType: row.eventType,
          message: row.message,
          attempts: row.attempts,
          createdAt: row.createdAt,
        }))
        .toSorted((a, b) => a.id - b.id);
    },

    async markDispatched({ id, now }: { id: number; now: Date }): Promise<void> {
      await db
        .update(o)
        .set({ dispatchedAt: now, claimedUntil: null, lastError: null })
        .where(eq(o.id, id));
    },

    /** Look at a row again later. */
    async defer({ id, until }: { id: number; until: Date }): Promise<void> {
      await db.update(o).set({ claimedUntil: until }).where(eq(o.id, id));
    },

    /** Release a failed row for a later retry (or give it up after too many attempts). */
    async markFailed({
      id,
      attempts,
      error,
      now,
    }: {
      id: number;
      attempts: number;
      error: string;
      now: Date;
    }): Promise<void> {
      const giveUp = attempts >= MAX_OUTBOX_ATTEMPTS;
      const backoffMs = Math.min(15 * 60_000, 2 ** attempts * 1000);
      await db
        .update(o)
        .set({
          lastError: error.slice(0, 2000),
          claimedUntil: giveUp ? null : new Date(now.getTime() + backoffMs),
          ...(giveUp ? { dispatchedAt: now } : {}),
        })
        .where(eq(o.id, id));
    },

    async pendingCount(): Promise<number> {
      const rows = await db.select({ id: o.id }).from(o).where(isNull(o.dispatchedAt));
      return rows.length;
    },
  };
}

export type OutboxStore = ReturnType<typeof createOutboxStore>;

/** Users holding a kind's gate rules (for `defaultFollowers`). */
export type DefaultFollowerResolver = (args: { ruleIds: string[] }) => Promise<string[]>;

/** Emits one problem automation trigger (the `problemHooks` hook of `event`). */
export type ProblemTriggerEmitter = (args: {
  event: ProblemTriggerEvent;
  payload: ProblemTriggerPayload;
  /** Set when it is old: automations and paging ignore it then. */
  occurredAt?: Date;
}) => Promise<void>;

/** The `trigger.payload` an automation sees for one outbox row. */
export function buildProblemTriggerPayload({
  event,
  problem,
  kindLabel,
  note,
}: {
  event: ProblemTriggerEvent;
  problem: RawProblemSnapshot;
  kindLabel: string;
  note: string | null;
}): ProblemTriggerPayload {
  return {
    event,
    problemId: problem.id,
    kindId: problem.kindId,
    kindLabel,
    title: problem.title,
    summary: problem.summary,
    severity: problem.severity,
    state: problem.state,
    systemId: problem.systemId,
    environmentId: problem.environmentId,
    key: problem.key,
    href: problem.href,
    openedAt: problem.openedAt.toISOString(),
    closedAt: problem.closedAt?.toISOString() ?? null,
    flapCount: problem.flapCount,
    occurrence: problem.occurrence,
    note,
  };
}

/**
 * Drain due outbox rows: run the kind's `notify` (only when the row carries a
 * message), the link hooks and the automation trigger, THEN stamp the row. A
 * crash between the two leaves the row claimed; it is retried after the lease
 * with the SAME idempotency key, which `notifyFollowers` uses to skip what it
 * already sent. The trigger is emitted LAST, so a failing notify or link hook
 * retries the row without having started automations; only a crash between
 * the emit and the stamp emits it twice (at least once).
 */
export async function dispatchOutbox({
  db,
  outbox,
  registry,
  now = () => new Date(),
  leaseMs = 60_000,
  limit = 50,
  defaultFollowers,
  emitTrigger,
  logger,
}: {
  db: ProblemsDb;
  outbox: OutboxStore;
  registry: ProblemsRegistry;
  now?: () => Date;
  leaseMs?: number;
  limit?: number;
  defaultFollowers: DefaultFollowerResolver;
  /** Emits the automation trigger of a row; omitted, no trigger fires. */
  emitTrigger?: ProblemTriggerEmitter;
  logger: { warn(message: string): void };
}): Promise<{ dispatched: number; failed: number }> {
  let dispatched = 0;
  let failed = 0;
  // Several passes: a problem's next row becomes claimable once the earlier one is stamped.
  for (let pass = 0; pass < 10; pass++) {
    const claimed = await outbox.claim({ now: now(), leaseMs, limit });
    if (claimed.length === 0) break;
    for (const row of claimed) {
      try {
        const outcome = await deliverRow({
          db,
          row,
          registry,
          defaultFollowers,
          emitTrigger,
          now: now(),
        });
        if (outcome === "defer") {
          await outbox.defer({ id: row.id, until: new Date(now().getTime() + DEFER_MS) });
          continue;
        }
        if (outcome === "dropped") {
          logger.warn(
            `[problems] did not send the "${row.message}" message of problem ${row.problemId}: it is from ${row.createdAt.toISOString()}`,
          );
        }
        await outbox.markDispatched({ id: row.id, now: now() });
        dispatched++;
      } catch (error) {
        failed++;
        const message = extractErrorMessage(error);
        logger.warn(
          `[problems] outbox row ${row.problemId}#${row.seq} (${row.eventType}) failed (attempt ${row.attempts}): ${message}`,
        );
        await outbox.markFailed({ id: row.id, attempts: row.attempts, error: message, now: now() });
      }
    }
  }
  return { dispatched, failed };
}

async function deliverRow({
  db,
  row,
  registry,
  defaultFollowers,
  emitTrigger,
  now,
}: {
  db: ProblemsDb;
  row: ClaimedOutboxRow;
  registry: ProblemsRegistry;
  defaultFollowers: DefaultFollowerResolver;
  emitTrigger?: ProblemTriggerEmitter;
  now: Date;
}): Promise<"done" | "dropped" | "defer"> {
  const [problem] = await db
    .select()
    .from(schema.problems)
    .where(eq(schema.problems.id, row.problemId));
  if (!problem) return "done"; // deleted meanwhile: nothing to send
  const fate = fateOfRow({ row, problem, now });
  if (fate === "defer") return "defer";
  const snapshot = rowToSnapshot(problem);
  const idempotencyKey = outboxIdempotencyKey({ problemId: row.problemId, seq: row.seq });

  const registered = registry.kind(problem.kindId);
  if (fate === "send" && row.message !== null && registered?.notify) {
    const ruleIds =
      registered.kind.defaultFollowers === "gate-rule-holders"
        ? gateRules({ gate: registered.kind.gate }).map((rule) => rule.qualifiedId)
        : [];
    await registered.notify({
      message: row.message,
      problem: snapshot,
      idempotencyKey,
      flapSummary:
        row.message === "recovered" || row.message === "flapping"
          ? flapSummary({ record: problem, until: problem.closedAt ?? problem.lastBadAt })
          : null,
      defaultFollowerUserIds: ruleIds.length > 0 ? await defaultFollowers({ ruleIds }) : [],
    });
  }

  const [event] = await db
    .select()
    .from(schema.problemEvents)
    .where(
      and(eq(schema.problemEvents.problemId, row.problemId), eq(schema.problemEvents.seq, row.seq)),
    );
  const links = LINK_HOOK_EVENT_TYPES.has(row.eventType)
    ? await db
        .select()
        .from(schema.problemLinks)
        .where(eq(schema.problemLinks.problemId, row.problemId))
    : [];
  for (const link of links) {
    const hook = registry.linkType(link.linkTypeId)?.registration.onProblemEvent;
    if (!hook) continue;
    await hook({
      problemId: row.problemId,
      objectId: link.objectId,
      eventType: row.eventType,
      note: event?.note ?? null,
      title: problem.title,
      href: snapshot.href,
      idempotencyKey: `${idempotencyKey}:${link.linkTypeId}:${link.objectId}`,
    });
  }

  const triggerEvent = problemTriggerEventOf({ eventType: row.eventType });
  if (emitTrigger && triggerEvent) {
    // The trigger payload carries the key at the kind's CURRENT version.
    const key = registered
      ? await registered.kind
          .readKey({ version: snapshot.keyVersion, data: snapshot.key })
          .catch(() => snapshot.key)
      : snapshot.key;
    await emitTrigger({
      event: triggerEvent,
      payload: buildProblemTriggerPayload({
        event: triggerEvent,
        problem: { ...snapshot, key },
        kindLabel: registered ? resolveText(registered.kind.label) : problem.kindId,
        note: event?.note ?? null,
      }),
      // Paging still ends the pages of a problem that closed long ago.
      ...(fate === "drop" ? { occurredAt: row.createdAt } : {}),
    });
  }
  return fate === "drop" && row.message !== null ? "dropped" : "done";
}
