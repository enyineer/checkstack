import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  max,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { containsPattern, readScopeSql, type SafeDatabase } from "@checkstack/backend-api";
import { resolveRoute, type PluginIcon } from "@checkstack/common";
import {
  ACTIVE_PROBLEM_STATES,
  ACTIVE_PROBLEMS_PAGE,
  type ActiveProblem,
  defaultProblemStory,
  deriveProblemWindows,
  nextResponder,
  plainProblemSummary,
  problemsRoutes,
  type ProblemEventType,
  type ProblemScopeClause,
  type ProblemState,
  type ProblemStory,
  type ProblemSummary,
  type ResponderRow,
} from "@checkstack/problems-common";
import * as schema from "./schema";
import type { CorrectStoredWording } from "./wording";
import {
  applyClose,
  applyReport,
  applyTimer,
  applyUnmute,
  withTrend,
  type LifecycleDecision,
  type LifecycleReport,
  type MuteRef,
  type ProblemRecord,
} from "./lifecycle";
import type { RawProblemSnapshot } from "./registry";

export type ProblemsDb = SafeDatabase<typeof schema>;
export type ProblemRow = typeof schema.problems.$inferSelect;
export type Tx = Parameters<Parameters<ProblemsDb["transaction"]>[0]>[0];

/** Announces, inside the deleting transaction, that these open problems are over. */
export type AnnounceRemoved = (args: { tx: Tx; rows: ProblemRow[] }) => Promise<void>;

/**
 * The timeline events that are carried to the outbox (messages, link hooks
 * and automation triggers). `recovering` is carried too, but only when the
 * problem is plainly recovering (not flapping); see {@link carriesToOutbox}.
 */
export const OUTBOX_EVENT_TYPES: ReadonlySet<ProblemEventType> = new Set([
  "opened",
  "reopened",
  "escalated",
  "deescalated",
  "closed",
  "unmuted",
]);

/** The outbox events linked objects (incidents) hear about. */
export const LINK_HOOK_EVENT_TYPES: ReadonlySet<ProblemEventType> = OUTBOX_EVENT_TYPES;

/**
 * Whether a timeline event goes to the outbox. A `recovering` event goes only
 * when the decision leaves the problem `recovering`: it fires the `recovered`
 * automation trigger, while a pass during flapping stays quiet.
 */
export function carriesToOutbox({
  type,
  stateAfter,
}: {
  type: ProblemEventType;
  stateAfter: ProblemRecord["state"];
}): boolean {
  if (type === "recovering") return stateAfter === "recovering";
  return OUTBOX_EVENT_TYPES.has(type);
}

/** The permalink page path of a problem. */
export function problemHref({ problemId }: { problemId: string }): string {
  return resolveRoute(problemsRoutes.routes.detail, { problemId });
}

export function rowToRecord(row: ProblemRow): ProblemRecord {
  return {
    id: row.id,
    state: row.state,
    severity: row.severity,
    title: row.title,
    summary: row.summary,
    openedAt: row.openedAt,
    backfilled: row.backfilled,
    lastBadAt: row.lastBadAt,
    recoveringSince: row.recoveringSince,
    closeAt: row.closeAt,
    closedAt: row.closedAt,
    flapCount: row.flapCount,
    flapStartedAt: row.flapStartedAt,
    occurrence: row.occurrence,
    recoveryMs: row.recoveryMs,
    flapLookbackMs: row.flapLookbackMs,
    observedAt: row.observedAt,
    mutedBy:
      row.mutedByKind !== null && row.mutedById !== null
        ? { kind: row.mutedByKind, id: row.mutedById }
        : null,
    openNotified: row.openNotified,
    announcedSeverity: row.announcedSeverity,
    seq: row.seq,
    evidenceAtOpen: row.evidenceAtOpen,
    evidenceAtClose: row.evidenceAtClose,
    evidenceLatest: row.evidenceLatest,
    evidenceVersion: row.evidenceVersion,
    storyAtOpen: row.storyAtOpen,
    storyLatest: row.storyLatest,
    storyAtClose: row.storyAtClose,
  };
}

function recordColumns(record: Omit<ProblemRecord, "id">) {
  return {
    state: record.state,
    severity: record.severity,
    title: record.title,
    summary: record.summary,
    openedAt: record.openedAt,
    backfilled: record.backfilled,
    lastBadAt: record.lastBadAt,
    recoveringSince: record.recoveringSince,
    closeAt: record.closeAt,
    closedAt: record.closedAt,
    flapCount: record.flapCount,
    flapStartedAt: record.flapStartedAt,
    occurrence: record.occurrence,
    recoveryMs: record.recoveryMs,
    flapLookbackMs: record.flapLookbackMs,
    observedAt: record.observedAt,
    mutedByKind: record.mutedBy?.kind ?? null,
    mutedById: record.mutedBy?.id ?? null,
    openNotified: record.openNotified,
    announcedSeverity: record.announcedSeverity,
    seq: record.seq,
    evidenceAtOpen: record.evidenceAtOpen,
    evidenceAtClose: record.evidenceAtClose,
    evidenceLatest: record.evidenceLatest,
    evidenceVersion: record.evidenceVersion,
    storyAtOpen: record.storyAtOpen,
    storyLatest: record.storyLatest,
    storyAtClose: record.storyAtClose,
    updatedAt: new Date(),
  };
}

/**
 * Bring all three stored evidence blobs of a problem to schema version `to`,
 * so one `evidenceVersion` describes the whole row (a report at a newer kind
 * version migrates the stored evidence forward before it is applied).
 */
export async function carryEvidenceForward({
  record,
  to,
  migrateEvidence,
}: {
  record: ProblemRecord;
  to: number;
  migrateEvidence: (args: {
    version: number;
    data: Record<string, unknown>;
  }) => Promise<Record<string, unknown>>;
}): Promise<ProblemRecord> {
  const from = record.evidenceVersion;
  if (from === to) return record;
  return {
    ...record,
    evidenceAtOpen: await migrateEvidence({ version: from, data: record.evidenceAtOpen }),
    evidenceLatest: await migrateEvidence({ version: from, data: record.evidenceLatest }),
    evidenceAtClose:
      record.evidenceAtClose === null
        ? null
        : await migrateEvidence({ version: from, data: record.evidenceAtClose }),
    evidenceVersion: to,
  };
}

/** Identity of the key a report is about (already parsed by the kind). */
export interface KeyIdentity {
  kindId: string;
  dedupeKey: string;
  key: Record<string, unknown>;
  /** The key schema version `key` was parsed at (stored with the problem). */
  keyVersion: number;
  gateId: string;
  systemId: string | null;
  environmentId: string | null;
}

export interface ApplyResult {
  problemId: string | null;
  state: ProblemState | null;
  closeAt: Date | null;
  /** Outbox seqs written (dispatch them after commit). */
  outboxSeqs: number[];
}

const NO_CHANGE: ApplyResult = { problemId: null, state: null, closeAt: null, outboxSeqs: [] };

/** Link a problem to the object of the mute that silences it (see `ProblemMuteSource.linkType`). */
export interface MuteLink {
  mute: MuteRef;
  linkTypeId: string;
  label: string | null;
}

/**
 * Write the mute link in the transaction that muted the problem, so the
 * object's link hook sees the problem's first outbox row.
 */
async function linkMutedProblem({
  tx,
  decision,
  problemId,
  muteLink,
}: {
  tx: Tx;
  decision: LifecycleDecision;
  problemId: string | null;
  muteLink: MuteLink | null | undefined;
}): Promise<void> {
  if (!muteLink || !problemId || decision.action === "ignore") return;
  const mutedBy = decision.record.mutedBy;
  if (!mutedBy || mutedBy.kind !== muteLink.mute.kind || mutedBy.id !== muteLink.mute.id) return;
  await tx
    .insert(schema.problemLinks)
    .values({
      problemId,
      linkTypeId: muteLink.linkTypeId,
      objectId: muteLink.mute.id,
      label: muteLink.label,
    })
    .onConflictDoNothing();
}

async function persistDecision({
  tx,
  decision,
  identity,
}: {
  tx: Tx;
  decision: LifecycleDecision;
  identity: KeyIdentity | null;
}): Promise<ApplyResult> {
  if (decision.action === "ignore") return NO_CHANGE;
  let problemId: string;
  if (decision.action === "create") {
    if (!identity) throw new Error("A new problem needs its key identity");
    const [inserted] = await tx
      .insert(schema.problems)
      .values({
        kindId: identity.kindId,
        dedupeKey: identity.dedupeKey,
        key: identity.key,
        keyVersion: identity.keyVersion,
        gateId: identity.gateId,
        systemId: identity.systemId,
        environmentId: identity.environmentId,
        ...recordColumns(decision.record),
      })
      .returning({ id: schema.problems.id });
    if (!inserted) throw new Error("Failed to insert problem");
    problemId = inserted.id;
  } else {
    problemId = decision.record.id;
    const { id: _id, ...rest } = decision.record;
    await tx
      .update(schema.problems)
      .set(recordColumns(rest))
      .where(eq(schema.problems.id, problemId));
  }
  if (decision.events.length > 0) {
    await tx
      .insert(schema.problemEvents)
      .values(decision.events.map((event) => ({ problemId, ...event })));
  }
  const messageBySeq = new Map(decision.messages.map((m) => [m.seq, m.message]));
  const outbox = decision.events
    .filter((event) => carriesToOutbox({ type: event.type, stateAfter: decision.record.state }))
    .map((event) => ({
      problemId,
      seq: event.seq,
      eventType: event.type,
      message: messageBySeq.get(event.seq) ?? null,
      // When it happened: a problem that closed while no instance ran is closed
      // late, and its message is as old as the closing.
      createdAt: event.at,
    }));
  if (outbox.length > 0) {
    await tx.insert(schema.problemOutbox).values(outbox).onConflictDoNothing();
  }
  return {
    problemId,
    state: decision.record.state,
    closeAt: decision.record.closeAt,
    outboxSeqs: outbox.map((row) => row.seq),
  };
}

/** Serialize every writer of one (kind, key) for the rest of the transaction. */
const WORDING_PAGE = 200;

async function lockKey({ tx, kindId, dedupeKey }: { tx: Tx; kindId: string; dedupeKey: string }) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`problems:${kindId}:${dedupeKey}`}, 0))`,
  );
}

export interface SummaryLabels {
  labelOf(kindId: string): { label: string; icon: PluginIcon } | undefined;
}

export function rowToSummary({ row, labels }: { row: ProblemRow; labels: SummaryLabels }): ProblemSummary {
  const kind = labels.labelOf(row.kindId);
  const story = effectiveStoryOrNull({ row });
  return {
    id: row.id,
    kindId: row.kindId,
    // A kind that is no longer registered (its plugin was removed) is named
    // generically; the kind id is plugin-defined and never shown to people.
    kindLabel: kind?.label ?? "Unknown problem type",
    icon: kind?.icon ?? "CircleExclamationPoint",
    title: row.title,
    // Rows written before summaries were stored plain may still hold markdown.
    summary: plainProblemSummary({ summary: row.summary }),
    severity: row.severity,
    state: row.state,
    systemId: row.systemId,
    environmentId: row.environmentId,
    openedAt: row.openedAt,
    backfilled: row.backfilled,
    lastBadAt: row.lastBadAt,
    recoveringSince: row.recoveringSince,
    closeAt: row.closeAt,
    closedAt: row.closedAt,
    flapCount: row.flapCount,
    flapStartedAt: row.flapStartedAt,
    occurrence: row.occurrence,
    responderUserId: row.responderUserId,
    responderName: null,
    trend: story?.trend ?? null,
    headline: story?.headline ?? null,
    href: problemHref({ problemId: row.id }),
  };
}

/** The per-kind read predicate as SQL (see `buildProblemScopeClauses`). */
export function scopeClausesSql({ clauses }: { clauses: readonly ProblemScopeClause[] }): SQL {
  if (clauses.length === 0) return sql`false`;
  const parts = clauses.map((clause) => {
    const scoped = clause.scopes
      .map((scope) => readScopeSql({ scope, column: schema.problems.gateId }))
      .filter((part): part is SQL => part !== undefined);
    return and(inArray(schema.problems.kindId, clause.kindIds), ...scoped) ?? sql`true`;
  });
  return or(...parts) ?? sql`false`;
}

export interface ProblemListFilter {
  states?: ProblemState[];
  kindIds?: string[];
  systemIds?: string[];
  /** undefined = all; null = env-less only; id = that env (+ env-less unless includeUnscoped false). */
  environmentId?: string | null;
  includeUnscoped?: boolean;
  since?: Date;
  /** Only problems not tied to any system. */
  withoutSystem?: boolean;
  /** Only problems whose title contains this text (any letter case). */
  search?: string;
  /** Only problems that changed at or after this time (see {@link CHANGE_EVENT_TYPES}). */
  changedSince?: Date;
}

/**
 * The timeline events that make an existing problem "changed" besides its own
 * `opened_at` / `closed_at`: a severity escalation, and a flap (it came back
 * after closing: `reopened`, or `failing` for a further flap).
 */
export const CHANGE_EVENT_TYPES: readonly ProblemEventType[] = ["escalated", "reopened", "failing"];

export function listFilterSql({ filter }: { filter: ProblemListFilter }): SQL | undefined {
  const t = schema.problems;
  const parts: Array<SQL | undefined> = [];
  const states = filter.states ?? [...ACTIVE_PROBLEM_STATES];
  parts.push(inArray(t.state, states));
  if (filter.kindIds) parts.push(inArray(t.kindId, filter.kindIds));
  if (filter.systemIds) parts.push(inArray(t.systemId, filter.systemIds));
  if (filter.withoutSystem) parts.push(isNull(t.systemId));
  if (filter.search) parts.push(ilike(t.title, containsPattern(filter.search)));
  if (filter.environmentId === null) {
    parts.push(isNull(t.environmentId));
  } else if (filter.environmentId !== undefined) {
    parts.push(
      filter.includeUnscoped === false
        ? eq(t.environmentId, filter.environmentId)
        : or(eq(t.environmentId, filter.environmentId), isNull(t.environmentId)),
    );
  }
  if (filter.since) parts.push(or(isNull(t.closedAt), gte(t.closedAt, filter.since)));
  if (filter.changedSince) {
    const events = schema.problemEvents;
    // opened / closed come from the row (indexed), escalated / flapped from
    // the timeline (indexed by time); one set-based predicate, no per-row work.
    parts.push(
      or(
        gte(t.openedAt, filter.changedSince),
        gte(t.closedAt, filter.changedSince),
        inArray(
          t.id,
          sql`(SELECT ${events.problemId} FROM ${events} WHERE ${events.at} >= ${filter.changedSince} AND ${inArray(events.type, [...CHANGE_EVENT_TYPES])})`,
        ),
      ),
    );
  }
  return and(...parts);
}

export function createProblemStore({ db }: { db: ProblemsDb }) {
  const t = schema.problems;

  /**
   * Read the row to change, LOCKED: every writer takes `seq` from it for the
   * next timeline entry. A writer that read without the lock wrote an old `seq`
   * back over a concurrent one, and each later entry then collided for good.
   * `seq` is never behind the timeline here, which frees a problem left so.
   */
  const lockRow = async ({ tx, where }: { tx: Tx; where: SQL | undefined }) => {
    const [row] = await tx
      .select()
      .from(t)
      .where(where)
      .orderBy(desc(t.openedAt), desc(t.createdAt))
      .limit(1)
      .for("update");
    if (!row) return;
    const [timeline] = await tx
      .select({ last: max(schema.problemEvents.seq) })
      .from(schema.problemEvents)
      .where(eq(schema.problemEvents.problemId, row.id));
    return { ...row, seq: Math.max(row.seq, timeline?.last ?? 0) };
  };
  /** Problems of one kind whose key contains `match`. */
  const ofSubject = ({ kindId, match }: { kindId: string; match: Record<string, unknown> }) =>
    and(eq(t.kindId, kindId), sql`${t.key} @> ${JSON.stringify(match)}::jsonb`);

  /**
   * Delete problems, and announce the open ones as over in the same
   * transaction: their outbox rows go with them, and whoever acts on an open
   * problem (paging) would otherwise never hear that it ended.
   */
  const deleteAnnounced = async ({
    where,
    announce,
  }: {
    where: SQL | undefined;
    announce: AnnounceRemoved;
  }) =>
    db.transaction(async (tx) => {
      const removed = await tx.delete(t).where(where).returning();
      const open = removed.filter((row) => row.closedAt === null);
      if (open.length > 0) await announce({ tx, rows: open });
      return removed.length;
    });

  const loadForUpdate = ({ tx, problemId }: { tx: Tx; problemId: string }) =>
    lockRow({ tx, where: eq(t.id, problemId) });

  return {
    /**
     * Apply one report in ONE transaction: lock the key, dedupe the source
     * event, decide, and write row + timeline + outbox together.
     */
    async applyReport({
      identity,
      report,
      kind,
      sourceEventId,
      mutedNow,
      muteLink,
      migrateEvidence,
      now,
    }: {
      identity: KeyIdentity;
      report: LifecycleReport;
      /**
       * Brings stored evidence written at an older schema version up to the
       * report's version (the kind's migration chain). Without it, evidence is
       * assumed to be at the report's version.
       */
      migrateEvidence?: (args: {
        version: number;
        data: Record<string, unknown>;
      }) => Promise<Record<string, unknown>>;
      kind: { clear: "edge" | "quiet"; notifyOnDeescalate: boolean };
      sourceEventId?: string;
      mutedNow: MuteRef | null;
      now?: Date;
      /** Link the problem to the mute's object when `mutedNow` silences it. */
      muteLink?: MuteLink | null;
    }): Promise<ApplyResult & { duplicate: boolean }> {
      return db.transaction(async (tx) => {
        await lockKey({ tx, kindId: identity.kindId, dedupeKey: identity.dedupeKey });
        if (sourceEventId !== undefined) {
          const claimed = await tx
            .insert(schema.problemSourceEvents)
            .values({
              kindId: identity.kindId,
              dedupeKey: identity.dedupeKey,
              sourceEventId,
            })
            .onConflictDoNothing()
            .returning({ id: schema.problemSourceEvents.sourceEventId });
          if (claimed.length === 0) {
            const [seen] = await tx
              .select({ problemId: schema.problemSourceEvents.problemId })
              .from(schema.problemSourceEvents)
              .where(
                and(
                  eq(schema.problemSourceEvents.kindId, identity.kindId),
                  eq(schema.problemSourceEvents.dedupeKey, identity.dedupeKey),
                  eq(schema.problemSourceEvents.sourceEventId, sourceEventId),
                ),
              );
            const problemId = seen?.problemId ?? null;
            const [row] = problemId
              ? await tx.select().from(t).where(eq(t.id, problemId))
              : [];
            return {
              problemId,
              state: row?.state ?? null,
              closeAt: row?.closeAt ?? null,
              outboxSeqs: [],
              duplicate: true,
            };
          }
        }
        const latestRow = await lockRow({
          tx,
          where: and(eq(t.kindId, identity.kindId), eq(t.dedupeKey, identity.dedupeKey)),
        });
        const reportVersion = report.evidenceVersion ?? 1;
        let latest = latestRow ? rowToRecord(latestRow) : null;
        if (latest && migrateEvidence) {
          latest = await carryEvidenceForward({ record: latest, to: reportVersion, migrateEvidence });
        }
        const current = latest && latest.state !== "closed" ? latest : null;
        const decision = applyReport({ current, latest, report, kind, mutedNow, now });
        const result = await persistDecision({ tx, decision, identity });
        await linkMutedProblem({ tx, decision, problemId: result.problemId, muteLink });
        const appliedTo = result.problemId ?? current?.id ?? null;
        if (sourceEventId !== undefined && appliedTo) {
          await tx
            .update(schema.problemSourceEvents)
            .set({ problemId: appliedTo })
            .where(
              and(
                eq(schema.problemSourceEvents.kindId, identity.kindId),
                eq(schema.problemSourceEvents.dedupeKey, identity.dedupeKey),
                eq(schema.problemSourceEvents.sourceEventId, sourceEventId),
              ),
            );
        }
        if (decision.action === "ignore") {
          return {
            problemId: current?.id ?? null,
            state: current?.state ?? null,
            closeAt: current?.closeAt ?? null,
            outboxSeqs: [],
            duplicate: false,
          };
        }
        return { ...result, duplicate: false };
      });
    },

    /** Close a problem whose `closeAt` passed. Idempotent. */
    async fireTimer({ problemId, now }: { problemId: string; now: Date }): Promise<ApplyResult> {
      return db.transaction(async (tx) => {
        const row = await loadForUpdate({ tx, problemId });
        if (!row) return NO_CHANGE;
        const decision = applyTimer({ current: rowToRecord(row), now });
        return persistDecision({ tx, decision, identity: null });
      });
    },

    /**
     * Close the open problem of a key whose source stopped watching it.
     * Nothing happens when it has none.
     */
    async closeActive({
      kindId,
      dedupeKey,
      reason,
      story,
      now,
    }: {
      kindId: string;
      dedupeKey: string;
      reason: string;
      story?: ProblemStory;
      now: Date;
    }): Promise<ApplyResult> {
      return db.transaction(async (tx) => {
        await lockKey({ tx, kindId, dedupeKey });
        const row = await lockRow({
          tx,
          where: and(eq(t.kindId, kindId), eq(t.dedupeKey, dedupeKey), isNull(t.closedAt)),
        });
        if (!row) return NO_CHANGE;
        const decision = applyClose({ current: rowToRecord(row), now, reason, story });
        return persistDecision({ tx, decision, identity: null });
      });
    },

    /** The key of every problem of a kind that is not closed. */
    async activeKeys({ kindId }: { kindId: string }) {
      return db
        .select({ keyVersion: t.keyVersion, key: t.key })
        .from(t)
        .where(and(eq(t.kindId, kindId), isNull(t.closedAt)));
    },

    /** Problems whose timer is due (for the sweep that catches missed timers). */
    async dueProblemIds({ now, limit }: { now: Date; limit: number }): Promise<string[]> {
      const rows = await db
        .select({ id: t.id })
        .from(t)
        .where(and(isNull(t.closedAt), lte(t.closeAt, now)))
        .orderBy(asc(t.closeAt))
        .limit(limit);
      return rows.map((row) => row.id);
    },

    /** Open problems silenced at open by one mute. */
    async mutedActive({ muteKind, muteId }: { muteKind: string; muteId: string }) {
      return db
        .select()
        .from(t)
        .where(and(eq(t.mutedByKind, muteKind), eq(t.mutedById, muteId), isNull(t.closedAt)));
    },

    /**
     * One page, in id order, of the open problems silenced by any mute (for the
     * sweep that re-asks the mute sources). `afterId` is the last id of the
     * page before.
     */
    async mutedOpen({ limit, afterId }: { limit: number; afterId?: string }) {
      return db
        .select()
        .from(t)
        .where(
          and(
            isNotNull(t.mutedByKind),
            isNull(t.closedAt),
            afterId === undefined ? undefined : gt(t.id, afterId),
          ),
        )
        .orderBy(asc(t.id))
        .limit(limit);
    },

    async applyUnmute({
      problemId,
      now,
      stillMuted,
      expected,
      muteLink,
    }: {
      problemId: string;
      now: Date;
      stillMuted: MuteRef | null;
      /** Only act while the problem is still muted by this mute. */
      expected: MuteRef;
      /** Link the problem to `stillMuted`'s object (its source declares a link type). */
      muteLink?: MuteLink | null;
    }): Promise<ApplyResult> {
      return db.transaction(async (tx) => {
        const row = await loadForUpdate({ tx, problemId });
        if (!row || row.mutedByKind !== expected.kind || row.mutedById !== expected.id) {
          return NO_CHANGE;
        }
        const decision = applyUnmute({ current: rowToRecord(row), now, stillMuted });
        const result = await persistDecision({ tx, decision, identity: null });
        await linkMutedProblem({ tx, decision, problemId: result.problemId, muteLink });
        return result;
      });
    },

    async findActive({ kindId, dedupeKey }: { kindId: string; dedupeKey: string }) {
      const [row] = await db
        .select()
        .from(t)
        .where(and(eq(t.kindId, kindId), eq(t.dedupeKey, dedupeKey), isNull(t.closedAt)))
        .limit(1);
      return row;
    },

    /**
     * Rewrite the names in stored problems (see `wording.ts`): the open one of
     * `dedupeKey`, or every problem of the kind. Writes no timeline entry and
     * sends nothing.
     */
    async correctWording({
      kindId,
      dedupeKey,
      correct,
    }: {
      kindId: string;
      dedupeKey?: string;
      correct: CorrectStoredWording;
    }): Promise<number> {
      const correctRow = async ({ id, key }: { id: string; key: string }) =>
        db.transaction(async (tx) => {
          await lockKey({ tx, kindId, dedupeKey: key });
          const [row] = await tx.select().from(t).where(eq(t.id, id)).for("update");
          const change = row ? await correct(row) : null;
          if (!change) return false;
          await tx.update(t).set(change.columns).where(eq(t.id, id));
          await tx
            .update(schema.problemEvents)
            .set({ note: change.openedTitle })
            .where(
              and(eq(schema.problemEvents.problemId, id), eq(schema.problemEvents.type, "opened")),
            );
          return true;
        });
      let corrected = 0;
      let afterId: string | undefined;
      for (;;) {
        const rows = await db
          .select()
          .from(t)
          .where(
            and(
              eq(t.kindId, kindId),
              dedupeKey === undefined
                ? undefined
                : and(eq(t.dedupeKey, dedupeKey), isNull(t.closedAt)),
              afterId === undefined ? undefined : gt(t.id, afterId),
            ),
          )
          .orderBy(asc(t.id))
          .limit(WORDING_PAGE);
        for (const row of rows) {
          // Most rows are right: only one that needs a change is locked.
          if (!(await correct(row))) continue;
          if (await correctRow({ id: row.id, key: row.dedupeKey })) corrected += 1;
        }
        if (rows.length < WORDING_PAGE) return corrected;
        afterId = rows.at(-1)?.id;
      }
    },

    /** The not-closed problem of each `(kindId, dedupeKey)`, one query. */
    async findActiveMany({
      kindId,
      dedupeKeys,
    }: {
      kindId: string;
      dedupeKeys: string[];
    }) {
      if (dedupeKeys.length === 0) return [];
      return db
        .select()
        .from(t)
        .where(
          and(eq(t.kindId, kindId), inArray(t.dedupeKey, dedupeKeys), isNull(t.closedAt)),
        );
    },

    /** Problems that are not closed, as paging needs them (see `ActiveProblem`). */
    async activeForPaging({
      problemIds,
      afterId,
    }: {
      problemIds?: string[];
      afterId?: string;
    }): Promise<ActiveProblem[]> {
      const rows = await db
        .select({
          id: t.id,
          systemId: t.systemId,
          kindId: t.kindId,
          title: t.title,
          severity: t.severity,
          mutedByKind: t.mutedByKind,
          openedAt: t.openedAt,
          responderPickedAt: t.responderPickedAt,
          lastBadAt: t.lastBadAt,
          recoveringSince: t.recoveringSince,
        })
        .from(t)
        .where(
          and(
            isNull(t.closedAt),
            problemIds ? inArray(t.id, problemIds) : isNotNull(t.systemId),
            afterId === undefined ? undefined : gt(t.id, afterId),
          ),
        )
        .orderBy(asc(t.id))
        .limit(ACTIVE_PROBLEMS_PAGE);
      if (rows.length === 0) return [];
      const events = schema.problemEvents;
      const starts = await db
        .select({
          problemId: events.problemId,
          type: events.type,
          seq: max(events.seq),
          at: max(events.at),
        })
        .from(events)
        .where(
          and(
            inArray(
              events.problemId,
              rows.map((row) => row.id),
            ),
            inArray(events.type, ["opened", "reopened", "unmuted", "escalated"]),
          ),
        )
        .groupBy(events.problemId, events.type);
      const byProblem = Map.groupBy(starts, (start) => start.problemId);
      return rows.map(({ mutedByKind, openedAt, recoveringSince, responderPickedAt, ...row }) => {
        const all = byProblem.get(row.id) ?? [];
        const own = all.filter(({ type }) => type !== "escalated");
        return {
          ...row,
          muted: mutedByKind !== null,
          episode: Math.max(
            0,
            ...own.flatMap(({ type, seq }) => (type === "unmuted" ? [] : [seq ?? 0])),
          ),
          noticedAt: new Date(
            Math.max(openedAt.getTime(), ...own.map(({ at }) => at?.getTime() ?? 0)),
          ),
          recovering: recoveringSince !== null,
          escalatedAt: all.find(({ type }) => type === "escalated")?.at ?? null,
          takenAt: responderPickedAt,
        };
      });
    },

    async getRow({ problemId }: { problemId: string }) {
      const [row] = await db.select().from(t).where(eq(t.id, problemId));
      return row;
    },

    async getRows({ problemIds }: { problemIds: string[] }) {
      if (problemIds.length === 0) return [];
      return db.select().from(t).where(inArray(t.id, problemIds));
    },

    /** A page of problems inside the caller's per-kind scope, filtered BEFORE limit/offset. */
    async list({
      clauses,
      filter,
      limit,
      offset,
      extra,
    }: {
      clauses: readonly ProblemScopeClause[];
      filter: ProblemListFilter;
      limit: number;
      offset: number;
      extra?: SQL;
    }): Promise<{ rows: ProblemRow[]; total: number }> {
      if (clauses.length === 0) return { rows: [], total: 0 };
      const where = and(scopeClausesSql({ clauses }), listFilterSql({ filter }), extra);
      const [rows, totals] = await Promise.all([
        db.select().from(t).where(where).orderBy(desc(t.openedAt), desc(t.id)).limit(limit).offset(offset),
        db.select({ total: count() }).from(t).where(where),
      ]);
      return { rows, total: totals[0]?.total ?? 0 };
    },

    async counts({
      clauses,
      filter,
    }: {
      clauses: readonly ProblemScopeClause[];
      filter: ProblemListFilter;
    }): Promise<Record<"open" | "recovering" | "flapping", number>> {
      const out = { open: 0, recovering: 0, flapping: 0 };
      if (clauses.length === 0) return out;
      const rows = await db
        .select({ state: t.state, n: count() })
        .from(t)
        .where(and(scopeClausesSql({ clauses }), listFilterSql({ filter })))
        .groupBy(t.state);
      for (const row of rows) {
        if (row.state === "open" || row.state === "recovering" || row.state === "flapping") {
          out[row.state] = row.n;
        }
      }
      return out;
    },

    /**
     * Keys (kind + dedupe key) that opened at least `minOpens` problems since
     * `since`, inside the caller's per-kind scope. ONE grouped query served by
     * `problems_opened_at_idx`; each group carries its latest problem.
     */
    async recurring({
      clauses,
      systemIds,
      since,
      minOpens,
      limit,
    }: {
      clauses: readonly ProblemScopeClause[];
      systemIds?: string[];
      since: Date;
      minOpens: number;
      limit: number;
    }): Promise<
      Array<{
        kindId: string;
        dedupeKey: string;
        opens: number;
        lastOpenedAt: Date;
        latestId: string;
        latestTitle: string;
      }>
    > {
      if (clauses.length === 0) return [];
      if (systemIds && systemIds.length === 0) return [];
      const opens = count();
      const lastOpenedAt = sql<Date>`max(${t.openedAt})`.mapWith(t.openedAt);
      return db
        .select({
          kindId: t.kindId,
          dedupeKey: t.dedupeKey,
          opens,
          lastOpenedAt,
          latestId: sql<string>`(array_agg(${t.id} ORDER BY ${t.openedAt} DESC, ${t.id} DESC))[1]`,
          latestTitle: sql<string>`(array_agg(${t.title} ORDER BY ${t.openedAt} DESC, ${t.id} DESC))[1]`,
        })
        .from(t)
        .where(
          and(
            scopeClausesSql({ clauses }),
            gte(t.openedAt, since),
            systemIds ? inArray(t.systemId, systemIds) : undefined,
          ),
        )
        .groupBy(t.kindId, t.dedupeKey)
        .having(gte(opens, minOpens))
        .orderBy(desc(opens), desc(lastOpenedAt), asc(t.kindId), asc(t.dedupeKey))
        .limit(limit);
    },

    async events({ problemId, limit }: { problemId: string; limit: number }) {
      const rows = await db
        .select()
        .from(schema.problemEvents)
        .where(eq(schema.problemEvents.problemId, problemId))
        .orderBy(desc(schema.problemEvents.seq))
        .limit(limit + 1);
      return { rows: rows.slice(0, limit).toReversed(), truncated: rows.length > limit };
    },

    async previousOccurrences({ row, limit }: { row: ProblemRow; limit: number }) {
      return db
        .select()
        .from(t)
        .where(and(eq(t.kindId, row.kindId), eq(t.dedupeKey, row.dedupeKey), ne(t.id, row.id)))
        .orderBy(desc(t.openedAt))
        .limit(limit);
    },

    async links({ problemId }: { problemId: string }) {
      return db
        .select()
        .from(schema.problemLinks)
        .where(eq(schema.problemLinks.problemId, problemId))
        .orderBy(asc(schema.problemLinks.createdAt));
    },

    async linkedProblemIds({ linkTypeId, objectId }: { linkTypeId: string; objectId: string }) {
      const rows = await db
        .select({ problemId: schema.problemLinks.problemId })
        .from(schema.problemLinks)
        .where(
          and(
            eq(schema.problemLinks.linkTypeId, linkTypeId),
            eq(schema.problemLinks.objectId, objectId),
          ),
        );
      return rows.map((row) => row.problemId);
    },

    async link({
      problemId,
      linkTypeId,
      objectId,
      label,
      now,
    }: {
      problemId: string;
      linkTypeId: string;
      objectId: string;
      label: string | null;
      now: Date;
    }): Promise<boolean> {
      return db.transaction(async (tx) => {
        const row = await loadForUpdate({ tx, problemId });
        if (!row) return false;
        const inserted = await tx
          .insert(schema.problemLinks)
          .values({ problemId, linkTypeId, objectId, label })
          .onConflictDoNothing()
          .returning({ id: schema.problemLinks.objectId });
        if (inserted.length === 0) return true;
        const seq = row.seq + 1;
        await tx.insert(schema.problemEvents).values({
          problemId,
          seq,
          at: now,
          type: "linked",
          severity: null,
          note: null,
          ref: { type: "link", linkTypeId, objectId, label },
        });
        await tx.update(t).set({ seq, updatedAt: now }).where(eq(t.id, problemId));
        return true;
      });
    },

    /**
     * Set or clear the responder, with a timeline entry. Idempotent: a no-op
     * (same user, or `onlyIfUnset` over an existing one) writes nothing.
     * `null` when the problem does not exist.
     */
    async setResponder({
      problemId,
      userId,
      onlyIfUnset,
      byPerson,
      note,
      now,
    }: {
      problemId: string;
      userId: string | null;
      onlyIfUnset: boolean;
      /** A person chose it, not a plugin. */
      byPerson: boolean;
      /** Timeline text for a change (the caller knows the names). */
      note: (args: { previous: string | null }) => string;
      now: Date;
    }) {
      return db.transaction(async (tx) => {
        const row = await loadForUpdate({ tx, problemId });
        if (!row) return null;
        const next = nextResponder({
          current: row.responderUserId,
          requested: userId,
          onlyIfUnset,
        });
        if (next.change === "unchanged") return next;
        const seq = row.seq + 1;
        await tx.insert(schema.problemEvents).values({
          problemId,
          seq,
          at: now,
          type: "responder",
          severity: null,
          note: note({ previous: row.responderUserId }),
        });
        await tx
          .update(t)
          .set({
            responderUserId: next.responderUserId,
            responderPickedAt: byPerson && next.responderUserId !== null ? now : null,
            seq,
            updatedAt: now,
          })
          .where(eq(t.id, problemId));
        return next;
      });
    },

    /**
     * The active problems of these systems that have a responder (for the
     * Home summary, see `summarizeSystemResponders`).
     */
    async responderRowsBySystem({
      systemIds,
    }: {
      systemIds: string[];
    }): Promise<ResponderRow[]> {
      if (systemIds.length === 0) return [];
      const rows = await db
        .select({
          id: t.id,
          systemId: t.systemId,
          responderUserId: t.responderUserId,
          severity: t.severity,
          openedAt: t.openedAt,
        })
        .from(t)
        .where(
          and(
            inArray(t.systemId, systemIds),
            isNotNull(t.responderUserId),
            isNull(t.closedAt),
          ),
        );
      const out: ResponderRow[] = [];
      for (const row of rows) {
        if (row.systemId && row.responderUserId) {
          out.push({ ...row, systemId: row.systemId, responderUserId: row.responderUserId });
        }
      }
      return out;
    },

    /** A deleted user is no longer anyone's responder. */
    async clearResponder({ userId }: { userId: string }): Promise<number> {
      const rows = await db
        .update(t)
        .set({ responderUserId: null, responderPickedAt: null })
        .where(eq(t.responderUserId, userId))
        .returning({ id: t.id });
      return rows.length;
    },

    async unlink({
      problemId,
      linkTypeId,
      objectId,
    }: {
      problemId: string;
      linkTypeId: string;
      objectId: string;
    }): Promise<void> {
      await db
        .delete(schema.problemLinks)
        .where(
          and(
            eq(schema.problemLinks.problemId, problemId),
            eq(schema.problemLinks.linkTypeId, linkTypeId),
            eq(schema.problemLinks.objectId, objectId),
          ),
        );
    },

    async deleteLinksForObject({ linkTypeId, objectId }: { linkTypeId: string; objectId: string }) {
      await db
        .delete(schema.problemLinks)
        .where(
          and(
            eq(schema.problemLinks.linkTypeId, linkTypeId),
            eq(schema.problemLinks.objectId, objectId),
          ),
        );
    },

    /** Delete every problem of a deleted system (timeline, outbox and links cascade). */
    async deleteForSystem({
      systemId,
      announce,
    }: {
      systemId: string;
      announce: AnnounceRemoved;
    }): Promise<number> {
      return deleteAnnounced({ where: eq(t.systemId, systemId), announce });
    },

    /** Delete problems of one kind whose key contains `match` (jsonb containment). */
    async deleteForSubject({
      kindId,
      match,
      announce,
    }: {
      kindId: string;
      match: Record<string, unknown>;
      announce: AnnounceRemoved;
    }): Promise<number> {
      return deleteAnnounced({ where: ofSubject({ kindId, match }), announce });
    },

    /** Delete closed problems older than the retention, in batches. */
    async sweepRetention({ before, batch }: { before: Date; batch: number }): Promise<number> {
      let total = 0;
      for (;;) {
        const ids = await db
          .select({ id: t.id })
          .from(t)
          .where(and(isNotNull(t.closedAt), lt(t.closedAt, before)))
          .limit(batch);
        if (ids.length === 0) return total;
        await db.delete(t).where(
          inArray(
            t.id,
            ids.map((row) => row.id),
          ),
        );
        total += ids.length;
        if (ids.length < batch) return total;
      }
    },

    async sweepSourceEvents({ before }: { before: Date }): Promise<void> {
      await db
        .delete(schema.problemSourceEvents)
        .where(lt(schema.problemSourceEvents.receivedAt, before));
    },

    /** Drop dispatched outbox rows older than `before`. */
    async sweepOutbox({ before }: { before: Date }): Promise<void> {
      await db
        .delete(schema.problemOutbox)
        .where(and(isNotNull(schema.problemOutbox.dispatchedAt), lt(schema.problemOutbox.dispatchedAt, before)));
    },
  };
}

export type ProblemStore = ReturnType<typeof createProblemStore>;

/** A row as the `notify` callback receives it (key and evidence untyped). */
export function rowToSnapshot(row: ProblemRow): RawProblemSnapshot {
  return {
    id: row.id,
    kindId: row.kindId,
    key: row.key,
    title: row.title,
    summary: plainProblemSummary({ summary: row.summary }),
    severity: row.severity,
    state: row.state,
    systemId: row.systemId,
    environmentId: row.environmentId,
    openedAt: row.openedAt,
    closedAt: row.closedAt,
    flapCount: row.flapCount,
    flapStartedAt: row.flapStartedAt,
    occurrence: row.occurrence,
    evidenceAtOpen: row.evidenceAtOpen,
    evidenceLatest: row.evidenceLatest,
    evidenceAtClose: row.evidenceAtClose,
    story: effectiveStory({ row }),
    href: problemHref({ problemId: row.id }),
    keyVersion: row.keyVersion,
    evidenceVersion: row.evidenceVersion,
  };
}

/**
 * The story readers see: the newest while the problem is not closed, the one
 * frozen at close afterwards. A row with no stored story (written before
 * stories, or by a kind that sends none) gets the default story built from its
 * title and summary, which never contains an id.
 */
export function effectiveStory({ row }: { row: ProblemRow }): ProblemStory {
  return (
    effectiveStoryOrNull({ row }) ??
    defaultProblemStory({ title: row.title, summary: plainProblemSummary({ summary: row.summary }) })
  );
}

/** The stored story readers see (see {@link effectiveStory}), or null when the row has none. */
export function effectiveStoryOrNull({ row }: { row: ProblemRow }): ProblemStory | null {
  // The trend is computed again: a row written by an older release carries one
  // that called a problem "same" while its numbers got worse.
  return withTrend({
    story: row.state === "closed" ? (row.storyAtClose ?? row.storyLatest) : row.storyLatest,
    atOpen: row.storyAtOpen,
  });
}

/** W and S of a stored problem (for the detail page). */
export function rowWindows(row: ProblemRow) {
  return deriveProblemWindows({
    recoveryMs: row.recoveryMs,
    flapLookbackMs: row.flapLookbackMs ?? undefined,
  });
}
