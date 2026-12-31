import { resolveText, unknownName } from "@checkstack/common";
import { and, asc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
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
import type { ProblemRow, ProblemsDb, Tx } from "./store";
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
     * order. A row is not claimable before its trigger was announced.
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
            isNotNull(o.triggerEmittedAt),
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
      await db.update(o).set({ claimedUntil: until }).where(and(eq(o.id, id), isNull(o.dispatchedAt)));
    },

    /**
     * Take the oldest row whose trigger was not announced yet (per problem in
     * order) and run `announce` in the transaction that stamps it: both happen
     * or neither does, and never twice. `announce` returns a time to look at
     * the row again later instead. False when nothing is waiting.
     */
    async announceNext({
      now,
      announce,
    }: {
      now: Date;
      announce: (args: { tx: Tx; row: ClaimedOutboxRow }) => Promise<Date | undefined>;
    }): Promise<boolean> {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(o)
          .where(
            and(
              isNull(o.dispatchedAt),
              isNull(o.triggerEmittedAt),
              or(isNull(o.claimedUntil), lt(o.claimedUntil, now)),
              sql`
                NOT EXISTS (
                                SELECT 1 FROM ${o} AS prior
                                WHERE prior.problem_id = ${o.problemId}
                                  AND prior.dispatched_at IS NULL
                                  AND prior.trigger_emitted_at IS NULL
                                  AND prior.seq < ${o.seq}
                              )
              `,
            ),
          )
          .orderBy(asc(o.id))
          .limit(1)
          .for("update", { skipLocked: true });
        if (!row) return false;
        const attempts = row.attempts + 1;
        const until = await announce({ tx, row: { ...row, attempts } });
        await tx
          .update(o)
          .set(until ? { claimedUntil: until, attempts } : { triggerEmittedAt: now })
          .where(eq(o.id, row.id));
        return true;
      });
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
        // Somebody else may have delivered it after this lease ran out.
        .where(and(eq(o.id, id), isNull(o.dispatchedAt)));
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
  /** The transaction that records it as announced. */
  tx: Tx;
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

/** The trigger payload carries the key at the kind's CURRENT version. */
async function triggerPayloadOf({
  row,
  event,
  note,
  registry,
}: {
  row: ProblemRow;
  event: ProblemTriggerEvent;
  note: string | null;
  registry: ProblemsRegistry;
}): Promise<ProblemTriggerPayload> {
  const snapshot = rowToSnapshot(row);
  const kind = registry.kind(row.kindId)?.kind;
  const key = kind
    ? await kind
        .readKey({ version: snapshot.keyVersion, data: snapshot.key })
        .catch(() => snapshot.key)
    : snapshot.key;
  return buildProblemTriggerPayload({
    event,
    problem: { ...snapshot, key },
    kindLabel: kind ? resolveText(kind.label) : unknownName({ thing: "kind" }),
    note,
  });
}

/** Announce open problems that are being deleted as over (see `AnnounceRemoved`). */
export async function emitRemoved({
  tx,
  rows,
  registry,
  emitTrigger,
  now,
}: {
  tx: Tx;
  rows: ProblemRow[];
  registry: ProblemsRegistry;
  emitTrigger: ProblemTriggerEmitter;
  now: Date;
}): Promise<void> {
  for (const row of rows) {
    await emitTrigger({
      event: "resolved",
      payload: await triggerPayloadOf({
        row: { ...row, state: "closed", closedAt: now },
        event: "resolved",
        note: "What it was about was removed",
        registry,
      }),
      tx,
    });
  }
}

/** Upper bound for one drain; the next job or the minutely sweep goes on. */
const MAX_ROWS_PER_DRAIN = 1000;
/**
 * How long one row may take before another instance delivers it. Longer than an
 * internal call can last (255 s): a status page may mail thousands of readers.
 */
const DELIVERY_LEASE_MS = 5 * 60_000;

/**
 * Drain due outbox rows in two steps.
 *
 * 1. The triggers of ALL waiting rows (automations, on-call paging), each
 *    announced exactly once, in the transaction that stamps the row. They come
 *    first so that no message, however slow or broken, holds up a page.
 * 2. The kind's `notify` (only when the row carries a message) and the link
 *    hooks, one claimed row at a time, THEN the row is stamped. A crash between
 *    the two leaves the row claimed; it is retried after the lease with the
 *    SAME idempotency key, which `notifyFollowers` uses to skip what it
 *    already sent.
 */
export async function dispatchOutbox({
  db,
  outbox,
  registry,
  now = () => new Date(),
  leaseMs = DELIVERY_LEASE_MS,
  defaultFollowers,
  emitTrigger,
  logger,
}: {
  db: ProblemsDb;
  outbox: OutboxStore;
  registry: ProblemsRegistry;
  now?: () => Date;
  leaseMs?: number;
  defaultFollowers: DefaultFollowerResolver;
  /** Emits the automation trigger of a row; omitted, no trigger fires. */
  emitTrigger?: ProblemTriggerEmitter;
  logger: { warn(message: string): void };
}): Promise<{ dispatched: number; failed: number }> {
  let dispatched = 0;
  let failed = 0;
  const announceWaiting = async () => {
    try {
      for (let i = 0; i < MAX_ROWS_PER_DRAIN; i++) {
        const more = await outbox.announceNext({
          now: now(),
          announce: ({ tx, row }) => announceRow({ tx, row, registry, emitTrigger, now: now() }),
        });
        if (!more) return;
      }
    } catch (error) {
      // Nothing was stamped: the next job or the minutely sweep tries again.
      failed++;
      logger.warn(`[problems] announcing a problem event failed: ${extractErrorMessage(error)}`);
    }
  };
  for (let i = 0; i < MAX_ROWS_PER_DRAIN; i++) {
    // Again before every message: new problems may have opened meanwhile.
    await announceWaiting();
    const [row] = await outbox.claim({ now: now(), leaseMs, limit: 1 });
    if (!row) break;
    try {
      const outcome = await deliverRow({ db, row, registry, defaultFollowers, now: now() });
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
  return { dispatched, failed };
}

/** Announce one row's trigger; returns when to look again if it has to wait. */
async function announceRow({
  tx,
  row,
  registry,
  emitTrigger,
  now,
}: {
  tx: Tx;
  row: ClaimedOutboxRow;
  registry: ProblemsRegistry;
  emitTrigger?: ProblemTriggerEmitter;
  now: Date;
}): Promise<Date | undefined> {
  const [problem] = await tx
    .select()
    .from(schema.problems)
    .where(eq(schema.problems.id, row.problemId));
  if (!problem) return;
  const fate = fateOfRow({ row, problem, now });
  if (fate === "defer") return new Date(now.getTime() + DEFER_MS);
  const event = problemTriggerEventOf({ eventType: row.eventType });
  if (!emitTrigger || !event) return;
  const [entry] = await tx
    .select({ note: schema.problemEvents.note })
    .from(schema.problemEvents)
    .where(
      and(eq(schema.problemEvents.problemId, row.problemId), eq(schema.problemEvents.seq, row.seq)),
    );
  await emitTrigger({
    event,
    payload: await triggerPayloadOf({ row: problem, event, note: entry?.note ?? null, registry }),
    // Paging still ends the pages of a problem that closed long ago.
    ...(fate === "drop" ? { occurredAt: row.createdAt } : {}),
    tx,
  });
}

async function deliverRow({
  db,
  row,
  registry,
  defaultFollowers,
  now,
}: {
  db: ProblemsDb;
  row: ClaimedOutboxRow;
  registry: ProblemsRegistry;
  defaultFollowers: DefaultFollowerResolver;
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

  return fate === "drop" && row.message !== null ? "dropped" : "done";
}
