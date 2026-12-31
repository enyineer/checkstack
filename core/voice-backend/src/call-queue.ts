import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  initialInterpreterState,
  type CallFailure,
  type CallStatus,
} from "@checkstack/voice-common";
import { announceMoreAlerts } from "./flow-nodes/more-alerts";
import {
  callRecords,
  type CallRecordRow,
  type CallTimelineEntry,
} from "./schema";
import type * as schema from "./schema";

/**
 * Which queued call is placed next, and what becomes of the others.
 *
 * A number gets ONE call at a time: a second one would only find the line busy.
 * What piled up for the same person meanwhile is announced in their next call
 * instead of a call each, so one phone and one job serve any number of alerts.
 * All of it is decided on the call rows, under a lock per number, so every pod
 * agrees and a duplicate job does nothing.
 */

type Db = SafeDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Nobody wants the phone call of a quarter of an hour ago. */
export const CALL_STALE_AFTER_MS = 15 * 60_000;

/** The first call and two more after a busy line or a provider error. */
export const MAX_CALL_ATTEMPTS = 3;

/**
 * A call that reported nothing for this long no longer keeps the number busy:
 * its pod may be gone. Longer than any provider lets a phone ring (2 minutes).
 */
export const LIVE_CALL_SILENCE_MS = 3 * 60_000;

/** A call still queued after this long lost its job: the sweep queues it again. */
export const REQUEUE_AFTER_MS = 2 * 60_000;

/**
 * How often a number may be dialed for one alert after `failure`. A provider
 * that rejects the sign-in or is set up wrong is not tried again: three wrong
 * sign-ins per alert can lock the account. One that cannot be reached gets one
 * redial, after the usual short pause.
 */
export function attemptsAllowed({
  failure,
}: {
  failure: CallFailure | undefined;
}): number {
  if (failure?.cause !== "provider") return MAX_CALL_ATTEMPTS;
  if (failure.stage === "setup" || failure.stage === "sign-in") return 1;
  return failure.stage === "reach" ? 2 : MAX_CALL_ATTEMPTS;
}

const LIVE_STATUSES: CallStatus[] = ["placing", "ringing", "answered"];

const secondsBeforeRedial = ({ attempt }: { attempt: number }) => attempt * 30;

export function isTooLate({
  call,
  now,
}: {
  call: Pick<CallRecordRow, "createdAt">;
  now: Date;
}): boolean {
  return now.getTime() - call.createdAt.getTime() > CALL_STALE_AFTER_MS;
}

const waitingForPlacement = and(
  eq(callRecords.status, "queued"),
  isNull(callRecords.coveredBy),
);

const keepsBusy = ({ now }: { now: Date }) =>
  and(
    inArray(callRecords.status, LIVE_STATUSES),
    gt(callRecords.updatedAt, new Date(now.getTime() - LIVE_CALL_SILENCE_MS)),
  );

const IMPORTANCE: Record<string, number> = { critical: 0, warning: 1, info: 2 };
const rankOf = ({ call }: { call: CallRecordRow }) =>
  IMPORTANCE[call.variables["problem.severity"] ?? ""] ?? 3;

/** The most important first, then the one waiting longest. */
export function byUrgency(a: CallRecordRow, b: CallRecordRow): number {
  return (
    rankOf({ call: a }) - rankOf({ call: b }) ||
    a.createdAt.getTime() - b.createdAt.getTime() ||
    a.callId.localeCompare(b.callId)
  );
}

/** Everybody who places a call to a number takes turns for the rest of the transaction. */
async function lockNumber({ tx, to }: { tx: Tx; to: string }): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`voice:number:${to}`}, 0))`,
  );
}

/**
 * The calls `callId` may be combined with, itself included: what waits for the
 * same person on the same number. A test call stands alone. Empty when the call
 * is no longer waiting, or its number is busy with another call.
 */
export async function waitingTogether({
  db,
  callId,
  now,
}: {
  db: Db | Tx;
  callId: string;
  now: Date;
}): Promise<CallRecordRow[]> {
  const [asked] = await db
    .select()
    .from(callRecords)
    .where(and(eq(callRecords.callId, callId), waitingForPlacement));
  if (!asked) return [];
  const [busy] = await db
    .select({ callId: callRecords.callId })
    .from(callRecords)
    .where(and(eq(callRecords.toAddress, asked.toAddress), keepsBusy({ now })))
    .limit(1);
  if (busy) return [];
  if (asked.notificationId === null) return [asked];
  return db
    .select()
    .from(callRecords)
    .where(
      and(
        eq(callRecords.toAddress, asked.toAddress),
        eq(callRecords.userId, asked.userId),
        isNotNull(callRecords.notificationId),
        waitingForPlacement,
      ),
    );
}

/** The alerts that `callIds` announce along with their own, from an earlier attempt. */
export async function coveredByCalls({
  db,
  callIds,
}: {
  db: Db;
  callIds: string[];
}): Promise<CallRecordRow[]> {
  return db
    .select()
    .from(callRecords)
    .where(
      and(
        inArray(callRecords.coveredBy, callIds),
        eq(callRecords.status, "queued"),
      ),
    );
}

/**
 * Claim the call to place now: the most urgent of those waiting with `callId`.
 * The others are marked as covered by it. Undefined when there is nothing to
 * place; a call left waiting is queued again when the number is free.
 */
export async function claimCall({
  db,
  callId,
  to,
  now,
}: {
  db: Db;
  callId: string;
  to: string;
  now: Date;
}): Promise<CallRecordRow | undefined> {
  return db.transaction(async (tx) => {
    await lockNumber({ tx, to });
    const waiting = await waitingTogether({ db: tx, callId, now });
    const [lead, ...others] = waiting.toSorted(byUrgency);
    if (!lead) return;
    const otherIds = others.map((call) => call.callId);
    if (otherIds.length > 0) {
      await tx
        .update(callRecords)
        .set({ coveredBy: lead.callId, updatedAt: now })
        .where(
          and(
            eq(callRecords.status, "queued"),
            or(
              inArray(callRecords.callId, otherIds),
              inArray(callRecords.coveredBy, otherIds),
            ),
          ),
        );
    }
    const [{ count } = { count: 0 }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(callRecords)
      .where(
        and(
          eq(callRecords.status, "queued"),
          eq(callRecords.coveredBy, lead.callId),
        ),
      );
    const [claimed] = await tx
      .update(callRecords)
      .set({
        status: "placing",
        compiledFlow: announceMoreAlerts({
          flow: lead.compiledFlow,
          count,
        }),
        updatedAt: now,
      })
      .where(and(eq(callRecords.callId, lead.callId), waitingForPlacement))
      .returning();
    return claimed;
  });
}

/** The person heard the call: it was picked up, whatever happened then. */
export const wasAnswered = ({ call }: { call: CallRecordRow }) =>
  call.interpreterState.status !== "idle";

/** Whether an unanswered call is placed once more. A phone nobody picks up is not: the escalation goes on. */
export function redials({
  call,
  failure,
  now,
}: {
  call: CallRecordRow;
  /** Why the call failed, when the provider said so. */
  failure?: CallFailure;
  now: Date;
}): boolean {
  return (
    call.notificationId !== null &&
    (call.status === "busy" || call.status === "failed") &&
    !wasAnswered({ call }) &&
    call.attempt < attemptsAllowed({ failure }) &&
    !isTooLate({ call, now })
  );
}

/** How a finished call went, in a sentence for the delivery log and the timeline of an alert. */
export function finishedDetail({
  status,
  detail,
}: {
  status: CallStatus;
  detail: string | undefined;
}): string | undefined {
  if (status === "busy") return "The line was busy";
  if (status === "no_answer") return "Nobody answered the call";
  if (status === "failed")
    return `The call failed: ${detail ?? "no reason given"}`;
  return undefined;
}

export interface SettledCall {
  /** Calls that ended, with what to report about each. */
  finished: Array<{
    call: CallRecordRow;
    detail: string | undefined;
    willRetry: boolean;
    /** No phone rang: somebody had already taken care of the alert. */
    notNeeded?: boolean;
  }>;
  /** The call to place next instead: a redial, or one that waited behind this one. */
  next?: { callId: string; delaySeconds: number };
}

const appendTimeline = ({ entry }: { entry: CallTimelineEntry }) =>
  sql`${callRecords.timeline} || ${JSON.stringify([entry])}::jsonb`;

const coveredBy = ({ callId }: { callId: string }) =>
  and(eq(callRecords.coveredBy, callId), eq(callRecords.status, "queued"));

/**
 * `call` ended without announcing the alerts it covered. Each of them goes by
 * its own age and its own attempts, not by those of `call`: the most urgent
 * that may still be placed takes over and covers the others, the rest end with
 * `reason`.
 */
async function handOverCovered({
  tx,
  call,
  wasPlaced,
  status,
  reason,
  failure,
  now,
}: {
  tx: Tx;
  call: CallRecordRow;
  failure?: CallFailure;
  /** The number was dialed, which used up an attempt of everybody in the call. */
  wasPlaced: boolean;
  /** How the alerts that get no further call end, and why. */
  status: CallStatus;
  reason: string | undefined;
  now: Date;
}): Promise<{ ended: CallRecordRow[]; next: SettledCall["next"] }> {
  const covered = await tx
    .select()
    .from(callRecords)
    .where(coveredBy({ callId: call.callId }))
    .for("update");
  const [heir, ...others] = covered
    .filter(
      (other) =>
        !isTooLate({ call: other, now }) &&
        (!wasPlaced || other.attempt < attemptsAllowed({ failure })),
    )
    .toSorted(byUrgency);
  if (heir) {
    const usedAttempts = wasPlaced ? 1 : 0;
    await tx
      .update(callRecords)
      .set({
        coveredBy: sql`CASE WHEN ${callRecords.callId} = ${heir.callId} THEN NULL ELSE ${heir.callId} END`,
        attempt: sql`${callRecords.attempt} + ${usedAttempts}`,
        updatedAt: now,
      })
      .where(
        inArray(
          callRecords.callId,
          [heir, ...others].map((other) => other.callId),
        ),
      );
  }
  const ended = await tx
    .update(callRecords)
    .set({
      status,
      timeline: appendTimeline({
        entry: { status, at: now.toISOString(), detail: reason?.slice(0, 500) },
      }),
      updatedAt: now,
    })
    .where(coveredBy({ callId: call.callId }))
    .returning();
  return {
    ended,
    next: heir && {
      callId: heir.callId,
      delaySeconds: wasPlaced
        ? secondsBeforeRedial({ attempt: heir.attempt })
        : 0,
    },
  };
}

/**
 * In the transaction that ends `call`: record the redial if there is one, and
 * end the calls it covered or hand them to the next call.
 */
export async function settleCall({
  tx,
  call,
  wasPlaced,
  detail,
  failure,
  now,
}: {
  tx: Tx;
  call: CallRecordRow;
  /** False when the call ended while it still waited to be placed. */
  wasPlaced: boolean;
  detail: string | undefined;
  failure?: CallFailure;
  now: Date;
}): Promise<SettledCall> {
  const reason = finishedDetail({ status: call.status, detail });
  if (redials({ call, failure, now })) {
    const attempt = call.attempt + 1;
    const callId = `${call.callId.replace(/-r\d+$/, "")}-r${attempt}`;
    await tx
      .insert(callRecords)
      .values({
        callId,
        attempt,
        notificationId: call.notificationId,
        userId: call.userId,
        providerId: call.providerId,
        toAddress: call.toAddress,
        flowId: call.flowId,
        locale: call.locale,
        status: "queued",
        compiledFlow: call.compiledFlow,
        interpreterState: initialInterpreterState(),
        variables: call.variables,
        context: call.context,
        ackActionId: call.ackActionId,
        strategyQualifiedId: call.strategyQualifiedId,
        timeline: [
          {
            status: "queued",
            at: now.toISOString(),
            detail: `Calling again: ${reason}`.slice(0, 500),
          },
        ],
        // The age of the alert, not of this attempt, decides when it is too late.
        createdAt: call.createdAt,
      })
      .onConflictDoNothing();
    await tx
      .update(callRecords)
      .set({
        coveredBy: callId,
        // They were part of this attempt too. The last one stays open to them,
        // because the redial they now wait for may be skipped.
        attempt: sql`LEAST(${callRecords.attempt} + 1, ${MAX_CALL_ATTEMPTS}::int)`,
        updatedAt: now,
      })
      .where(coveredBy({ callId: call.callId }));
    return {
      finished: [{ call, detail: reason, willRetry: true }],
      next: {
        callId,
        delaySeconds: secondsBeforeRedial({ attempt: call.attempt }),
      },
    };
  }
  if (
    (call.status === "busy" || call.status === "failed") &&
    !wasAnswered({ call })
  ) {
    const { ended, next } = await handOverCovered({
      tx,
      call,
      wasPlaced,
      status: call.status,
      reason,
      failure,
      now,
    });
    return {
      finished: [call, ...ended].map((other) => ({
        call: other,
        detail: reason,
        willRetry: false,
      })),
      next,
    };
  }
  // The phone rang for all of them: they end like the call did.
  const answered = wasAnswered({ call });
  const status = answered ? "completed" : call.status;
  const covered = await tx
    .update(callRecords)
    .set({
      status,
      timeline: appendTimeline({
        entry: {
          status,
          at: now.toISOString(),
          detail: answered
            ? "Announced in the call about another alert"
            : reason?.slice(0, 500),
        },
      }),
      updatedAt: now,
    })
    .where(coveredBy({ callId: call.callId }))
    .returning();
  return {
    finished: [
      { call, detail: reason, willRetry: false },
      ...covered.map((other) => ({
        call: other,
        detail: answered ? undefined : reason,
        willRetry: false,
      })),
    ],
  };
}

/** Why a call that waited for more than {@link CALL_STALE_AFTER_MS} is not placed. */
export const TOO_LATE_REASON =
  "it could not start within 15 minutes, because Checkstack was not running or had too many calls to make";

/**
 * End a waiting call whose alert somebody already took care of, whether it
 * waits on its own or is covered by another one. The alerts it covered may
 * still be open, so one of them takes its place. Undefined when the call no
 * longer waits.
 */
export async function skipCall({
  tx,
  call,
  now,
  from = "queued",
}: {
  tx: Tx;
  call: CallRecordRow;
  now: Date;
  /** `placing`: claimed, and found unwanted before it was dialed. */
  from?: "queued" | "placing";
}): Promise<SettledCall | undefined> {
  await lockNumber({ tx, to: call.toAddress });
  const detail = "Not called: somebody already took care of this alert";
  const [skipped] = await tx
    .update(callRecords)
    .set({
      status: "completed",
      timeline: appendTimeline({
        entry: { status: "completed", at: now.toISOString(), detail },
      }),
      updatedAt: now,
    })
    .where(
      and(eq(callRecords.callId, call.callId), eq(callRecords.status, from)),
    )
    .returning();
  if (!skipped) return;
  const reason = finishedDetail({ status: "failed", detail: TOO_LATE_REASON });
  const { ended, next } = await handOverCovered({
    tx,
    call: skipped,
    wasPlaced: false,
    status: "failed",
    reason,
    now,
  });
  return {
    finished: [
      { call: skipped, detail, willRetry: false, notNeeded: true },
      ...ended.map((other) => ({
        call: other,
        detail: reason,
        willRetry: false,
      })),
    ],
    next,
  };
}

/** One call waiting for `to`: running it combines whatever else waits there. */
export async function nextWaiting({
  db,
  to,
  exceptCallId,
}: {
  db: Db;
  to: string;
  exceptCallId: string | undefined;
}): Promise<string | undefined> {
  const waiting = await db
    .select({ callId: callRecords.callId })
    .from(callRecords)
    .where(and(eq(callRecords.toAddress, to), waitingForPlacement))
    .orderBy(asc(callRecords.createdAt))
    .limit(2);
  return waiting.find((call) => call.callId !== exceptCallId)?.callId;
}

/** One call per number whose waiting calls lost their job (a pod died, the queue was down). */
export async function callsWithoutJob({
  db,
  now,
}: {
  db: Db;
  now: Date;
}): Promise<string[]> {
  const rows = await db
    .selectDistinctOn([callRecords.toAddress], { callId: callRecords.callId })
    .from(callRecords)
    .where(
      and(
        waitingForPlacement,
        lt(callRecords.updatedAt, new Date(now.getTime() - REQUEUE_AFTER_MS)),
      ),
    )
    .orderBy(asc(callRecords.toAddress), asc(callRecords.createdAt))
    .limit(200);
  return rows.map((row) => row.callId);
}
