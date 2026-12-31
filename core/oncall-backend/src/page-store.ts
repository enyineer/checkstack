import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lte,
  not,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type {
  PageAckVia,
  PageEventType,
  PageSource,
} from "@checkstack/oncall-common";
import * as schema from "./schema";
import type { OncallTransaction } from "./service";

type Db = SafeDatabase<typeof schema>;

export type PageRow = typeof schema.pages.$inferSelect;
export type PageEventRow = typeof schema.pageEvents.$inferSelect;

/** The unique key of "one active page per system and problem". */
export function pageDedupeKey({
  systemId,
  problemId,
}: {
  systemId: string;
  problemId: string | null | undefined;
}): string {
  return `${systemId}:${problemId ?? "-"}`;
}

/** What a phone call adds to the timeline of a page. */
export type CallEventType = Extract<
  PageEventType,
  "delivered" | "delivery_failed" | "declined" | "escalate_requested"
>;

export interface NewPageEvent {
  type: PageEventType;
  level?: number | null;
  cycle?: number | null;
  userId?: string | null;
  channel?: string | null;
  detail?: string | null;
  notificationId?: string | null;
  at?: Date;
}

/** Runs in the transaction of a page change: what it writes commits with the change or not at all. */
export type PageWriteHook = (args: {
  tx: OncallTransaction;
  page: PageRow;
}) => Promise<void>;

/** What is stored together with a change of a page. */
export interface PageChange {
  events?: NewPageEvent[];
  onWritten?: PageWriteHook;
}

const ACTIVE = ["open", "acknowledged"];

const eventRow = ({
  pageId,
  event,
}: {
  pageId: string;
  event: NewPageEvent;
}): typeof schema.pageEvents.$inferInsert => ({
  id: crypto.randomUUID(),
  pageId,
  at: event.at ?? new Date(),
  type: event.type,
  level: event.level ?? null,
  cycle: event.cycle ?? null,
  userId: event.userId ?? null,
  channel: event.channel ?? null,
  detail: event.detail ?? null,
  notificationId: event.notificationId ?? null,
});

/**
 * The alert in the other tool must end when the page is answered or over: due
 * at once when it was raised, or may have been, and is not closed yet. It may
 * have been as soon as a target is stored: an attempt that failed can still have
 * arrived there, also when raising it was given up.
 */
const handoffDueWhenEnded = ({ at }: { at: Date }) =>
  sql`
    CASE WHEN ${schema.pages.externalClosedAt} IS NULL
        AND (${schema.pages.externalAlertId} IS NOT NULL
          OR ${schema.pages.handoffTarget} IS NOT NULL
          OR ${schema.pages.handoffDueAt} IS NOT NULL)
        THEN ${sql.param(at, schema.pages.handoffDueAt)}::timestamp END
  `;

/**
 * Durable page state. Every transition is a conditional UPDATE (`WHERE status`
 * and, for escalation, the position the caller saw), so two pods racing on the
 * same page can never both win; the loser gets `false` / `undefined` and does
 * nothing. The timeline, the events for other plugins and the messages to other
 * tools are written in the transaction of the transition: a page never changes
 * without them, and a failed change can simply be tried again.
 */
/** The pages one view of the alert list shows. */
function pagesInView({
  filter,
  systemIds,
}: {
  filter: "active" | "history" | "all";
  systemIds: string[] | undefined;
}): SQL | undefined {
  const statusFilter =
    filter === "active"
      ? inArray(schema.pages.status, ACTIVE)
      : filter === "history"
        ? inArray(schema.pages.status, ["resolved", "expired"])
        : undefined;
  const systemFilter =
    systemIds === undefined
      ? undefined
      : systemIds.length === 0
        ? sql`false`
        : inArray(schema.pages.systemId, systemIds);
  return and(statusFilter, systemFilter, isNull(schema.pages.systemDeletedAt));
}

const mergeDelivery = ({ patch }: { patch: schema.NotifiedDelivery }) =>
  sql`COALESCE(${schema.pageEvents.delivery}, '{}'::jsonb) || ${JSON.stringify(patch)}::jsonb`;
export class PageStore {
  constructor(private readonly db: Db) {}

  /** Run a conditional update and store what belongs to it, when it applied. */
  private async change({
    events = [],
    onWritten,
    update,
  }: PageChange & {
    update: (args: { tx: OncallTransaction }) => Promise<PageRow | undefined>;
  }): Promise<PageRow | undefined> {
    return this.db.transaction(async (tx) => {
      const page = await update({ tx });
      if (!page) return;
      if (events.length > 0) {
        await tx
          .insert(schema.pageEvents)
          .values(events.map((event) => eventRow({ pageId: page.id, event })))
          .onConflictDoNothing();
      }
      await onWritten?.({ tx, page });
      return page;
    });
  }

  /**
   * Insert a new open page, or return the one that is already there
   * (`created: false`): the active page of the same system and problem, or the
   * page of the same time the problem started, whatever became of it.
   */
  async openPage({
    page: input,
    ...change
  }: PageChange & {
    page: {
      id: string;
      systemId: string;
      problemId: string | null;
      problemEpisode: number | null;
      incidentId: string | null;
      title: string;
      severity: string | null;
      source: PageSource;
      policyId: string | null;
      scheduleId: string | null;
      openedByUserId: string | null;
      openedAt: Date;
      /** When to raise the alert in another tool; null when nothing does that. */
      handoffDueAt: Date | null;
    };
  }): Promise<{ page: PageRow; created: boolean }> {
    const dedupeKey = pageDedupeKey(input);
    const inserted = await this.change({
      ...change,
      update: async ({ tx }) => {
        const [row] = await tx
          .insert(schema.pages)
          .values({ ...input, dedupeKey })
          .onConflictDoNothing()
          .returning();
        return row;
      },
    });
    if (inserted) return { page: inserted, created: true };
    const [existing] = await this.db
      .select()
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.dedupeKey, dedupeKey),
          or(
            inArray(schema.pages.status, ACTIVE),
            input.problemEpisode === null
              ? undefined
              : eq(schema.pages.problemEpisode, input.problemEpisode),
          ),
        ),
      )
      .orderBy(desc(schema.pages.openedAt))
      .limit(1);
    // The active page closed between the insert and the read: retry once.
    if (!existing) return this.openPage({ page: input, ...change });
    return { page: existing, created: false };
  }

  /** Every page raised for these problems, whatever its state. */
  async pagesOfProblems({
    problemIds,
  }: {
    problemIds: string[];
  }): Promise<PageRow[]> {
    if (problemIds.length === 0) return [];
    return this.db
      .select()
      .from(schema.pages)
      .where(inArray(schema.pages.problemId, problemIds));
  }

  /** Active pages that belong to a problem. */
  async activeProblemPages(): Promise<PageRow[]> {
    return this.db
      .select()
      .from(schema.pages)
      .where(
        and(
          isNotNull(schema.pages.problemId),
          inArray(schema.pages.status, ACTIVE),
        ),
      );
  }

  async getPage({ id }: { id: string }): Promise<PageRow | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.pages)
      .where(eq(schema.pages.id, id));
    return row;
  }

  async listPages({
    filter,
    systemIds,
    limit,
  }: {
    filter: "active" | "history" | "all";
    /** Restrict to these systems; undefined = no restriction. */
    systemIds?: string[];
    limit: number;
  }): Promise<PageRow[]> {
    return this.db
      .select()
      .from(schema.pages)
      .where(pagesInView({ filter, systemIds }))
      .orderBy(desc(schema.pages.openedAt), desc(schema.pages.id))
      .limit(limit);
  }

  /** The systems that have pages in this view. */
  async pageSystemIds({
    filter,
    systemIds,
  }: {
    filter: "active" | "history" | "all";
    systemIds?: string[];
  }): Promise<string[]> {
    const rows = await this.db
      .selectDistinct({ systemId: schema.pages.systemId })
      .from(schema.pages)
      .where(pagesInView({ filter, systemIds }));
    return rows.map((row) => row.systemId);
  }

  /** Active pages of a problem (to resolve them when it closes). */
  async activePagesOfProblem({
    problemId,
  }: {
    problemId: string;
  }): Promise<PageRow[]> {
    return this.db
      .select()
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.problemId, problemId),
          inArray(schema.pages.status, ACTIVE),
        ),
      );
  }

  /** Active pages raised for an incident (to resolve them when it resolves). */
  async activePagesOfIncident({
    incidentId,
  }: {
    incidentId: string;
  }): Promise<PageRow[]> {
    return this.db
      .select()
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.incidentId, incidentId),
          inArray(schema.pages.status, ACTIVE),
        ),
      );
  }

  /** Which of these pages the user was notified on (a `notified` event). */
  async pageIdsNotifiedTo({
    userId,
    pageIds,
  }: {
    userId: string;
    pageIds: string[];
  }): Promise<Set<string>> {
    if (pageIds.length === 0) return new Set();
    const rows = await this.db
      .selectDistinct({ pageId: schema.pageEvents.pageId })
      .from(schema.pageEvents)
      .where(
        and(
          inArray(schema.pageEvents.pageId, pageIds),
          eq(schema.pageEvents.type, "notified"),
          eq(schema.pageEvents.userId, userId),
        ),
      );
    return new Set(rows.map((row) => row.pageId));
  }

  /** Active pages of a system (Home triage acknowledges them). */
  async activePagesOfSystem({
    systemId,
  }: {
    systemId: string;
  }): Promise<PageRow[]> {
    return this.db
      .select()
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.systemId, systemId),
          inArray(schema.pages.status, ACTIVE),
        ),
      );
  }

  /** Open pages that wait for their timer, the next one due first. */
  async armedPages({ limit }: { limit: number }) {
    const rows = await this.db
      .select()
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.status, "open"),
          isNotNull(schema.pages.nextEscalationAt),
        ),
      )
      .orderBy(asc(schema.pages.nextEscalationAt))
      .limit(limit);
    return rows.flatMap((row) =>
      row.nextEscalationAt
        ? [{ ...row, nextEscalationAt: row.nextEscalationAt }]
        : [],
    );
  }

  /**
   * Open pages whose escalation timer is overdue, and open pages nobody was
   * alerted for yet, which have no timer (the sweep's backstop).
   */
  async duePages({
    now,
    graceMs,
    limit,
  }: {
    now: Date;
    graceMs: number;
    limit: number;
  }): Promise<PageRow[]> {
    const cutoff = new Date(now.getTime() - graceMs);
    return this.db
      .select()
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.status, "open"),
          or(
            lte(schema.pages.nextEscalationAt, cutoff),
            and(
              isNull(schema.pages.nextEscalationAt),
              lte(schema.pages.openedAt, cutoff),
            ),
          ),
        ),
      )
      .orderBy(asc(schema.pages.nextEscalationAt))
      .limit(limit);
  }

  /**
   * Move an open page to a position and arm its timer, for the first time:
   * conditional on the page still being open and not already there or past it,
   * so of a retried or duplicated step only one does it. Undefined when it no
   * longer applies.
   */
  async enterPosition({
    id,
    level,
    cycle,
    nextEscalationAt,
    ...change
  }: PageChange & {
    id: string;
    level: number;
    cycle: number;
    nextEscalationAt: Date;
  }): Promise<PageRow | undefined> {
    return this.change({
      ...change,
      update: async ({ tx }) => {
        const [row] = await tx
          .update(schema.pages)
          .set({
            currentLevel: level,
            cycle,
            nextEscalationAt,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.pages.id, id),
              eq(schema.pages.status, "open"),
              // A position is ordered by cycle, then level. A page that was just
              // opened is at the first one without having alerted anybody.
              or(
                sql`(${schema.pages.cycle}, ${schema.pages.currentLevel}) < (${cycle}, ${level})`,
                and(
                  eq(schema.pages.cycle, cycle),
                  eq(schema.pages.currentLevel, level),
                  isNull(schema.pages.nextEscalationAt),
                ),
              ),
            ),
          )
          .returning();
        return row;
      },
    });
  }

  /**
   * Start the overdue timer of an open page again, without moving it. Undefined
   * when the page moved, ended, or somebody else just did it.
   */
  async rearm({
    id,
    level,
    cycle,
    now,
    nextEscalationAt,
    ...change
  }: PageChange & {
    id: string;
    level: number;
    cycle: number;
    now: Date;
    nextEscalationAt: Date;
  }): Promise<PageRow | undefined> {
    return this.change({
      ...change,
      update: async ({ tx }) => {
        const [row] = await tx
          .update(schema.pages)
          .set({ nextEscalationAt, updatedAt: now })
          .where(
            and(
              eq(schema.pages.id, id),
              eq(schema.pages.status, "open"),
              eq(schema.pages.currentLevel, level),
              eq(schema.pages.cycle, cycle),
              lte(schema.pages.nextEscalationAt, now),
            ),
          )
          .returning();
        return row;
      },
    });
  }

  /** open -> acknowledged. Undefined when the page was not open. */
  async acknowledge({
    id,
    userId,
    via,
    at,
    ...change
  }: PageChange & {
    id: string;
    userId: string;
    via: PageAckVia;
    at: Date;
  }): Promise<PageRow | undefined> {
    return this.end({
      ...change,
      id,
      from: ["open"],
      at,
      set: {
        status: "acknowledged",
        acknowledgedAt: at,
        acknowledgedByUserId: userId,
        acknowledgedVia: via,
      },
    });
  }

  /** open|acknowledged -> resolved. */
  async resolve({
    id,
    at,
    ...change
  }: PageChange & { id: string; at: Date }): Promise<PageRow | undefined> {
    return this.end({
      ...change,
      id,
      from: ACTIVE,
      at,
      set: { status: "resolved", resolvedAt: at },
    });
  }

  /** open -> expired (nobody answered). */
  async expire({
    id,
    at,
    ...change
  }: PageChange & { id: string; at: Date }): Promise<PageRow | undefined> {
    return this.end({
      ...change,
      id,
      from: ["open"],
      at,
      set: { status: "expired", expiredAt: at },
    });
  }

  /** Leave `from` for a state that needs nobody's answer anymore. */
  private async end({
    id,
    from,
    at,
    set,
    ...change
  }: PageChange & {
    id: string;
    from: string[];
    at: Date;
    set: Partial<typeof schema.pages.$inferInsert>;
  }): Promise<PageRow | undefined> {
    return this.change({
      ...change,
      update: async ({ tx }) => {
        const [row] = await tx
          .update(schema.pages)
          .set({
            ...set,
            nextEscalationAt: null,
            handoffDueAt: handoffDueWhenEnded({ at }),
            handoffAttempts: 0,
            updatedAt: at,
          })
          .where(
            and(eq(schema.pages.id, id), inArray(schema.pages.status, from)),
          )
          .returning();
        return row;
      },
    });
  }

  // ===========================================================================
  // The alert in another tool
  // ===========================================================================

  /**
   * Take what is left to do for a page's alert in the other tool. The new due
   * time is the lease: nobody else takes it before then, and a worker that dies
   * leaves it due again. Undefined when nothing is due.
   */
  async claimHandoff({
    id,
    dueBy,
    leaseUntil,
  }: {
    id: string;
    /** Take it when it is due at this time. */
    dueBy: Date;
    leaseUntil: Date;
  }): Promise<PageRow | undefined> {
    const [row] = await this.db
      .update(schema.pages)
      .set({
        handoffDueAt: leaseUntil,
        handoffAttempts: sql`${schema.pages.handoffAttempts} + 1`,
      })
      .where(
        and(eq(schema.pages.id, id), lte(schema.pages.handoffDueAt, dueBy)),
      )
      .returning();
    return row;
  }

  /** Remember where the alert is about to be raised, before it is. */
  async setHandoffTarget({
    id,
    target,
  }: {
    id: string;
    target: schema.HandoffTarget;
  }): Promise<void> {
    await this.db
      .update(schema.pages)
      .set({ handoffTarget: target })
      .where(eq(schema.pages.id, id));
  }

  /**
   * The alert was raised, or there is none to raise anymore. When the page ended
   * in the meantime, closing what is, or may be, there is due at once.
   */
  async finishRaise({
    id,
    externalAlertId,
    now,
    ...change
  }: PageChange & {
    id: string;
    externalAlertId: string | null;
    now: Date;
  }): Promise<PageRow | undefined> {
    return this.change({
      ...change,
      update: async ({ tx }) => {
        const [row] = await tx
          .update(schema.pages)
          .set({
            externalAlertId,
            externalClosedAt: null,
            handoffAttempts: 0,
            handoffDueAt: sql`
              CASE WHEN ${schema.pages.status} <> 'open'
                  AND (${externalAlertId !== null} OR ${schema.pages.handoffTarget} IS NOT NULL)
                  THEN ${sql.param(now, schema.pages.handoffDueAt)}::timestamp END
            `,
          })
          .where(eq(schema.pages.id, id))
          .returning();
        return row;
      },
    });
  }

  /**
   * The rest of an attempt, for whoever still holds the lease: closed there
   * (`closedAt`), to be tried again (`dueAt`), or given up (neither).
   */
  async finishHandoff({
    id,
    leaseUntil,
    closedAt = null,
    dueAt = null,
    ...change
  }: PageChange & {
    id: string;
    leaseUntil: Date;
    closedAt?: Date | null;
    dueAt?: Date | null;
  }): Promise<PageRow | undefined> {
    return this.change({
      ...change,
      update: async ({ tx }) => {
        const [row] = await tx
          .update(schema.pages)
          .set({ externalClosedAt: closedAt, handoffDueAt: dueAt })
          .where(
            and(
              eq(schema.pages.id, id),
              eq(schema.pages.handoffDueAt, leaseUntil),
            ),
          )
          .returning();
        return row;
      },
    });
  }

  /** Pages with something left to raise or close, whose job was lost. */
  async dueHandoffs({
    before,
    limit,
  }: {
    before: Date;
    limit: number;
  }): Promise<PageRow[]> {
    return this.db
      .select()
      .from(schema.pages)
      .where(lte(schema.pages.handoffDueAt, before))
      .orderBy(asc(schema.pages.handoffDueAt))
      .limit(limit);
  }

  async addEvents({
    pageId,
    events,
  }: {
    pageId: string;
    events: NewPageEvent[];
  }): Promise<void> {
    if (events.length === 0) return;
    // A person is notified once per position: a repeated step adds nothing.
    await this.db
      .insert(schema.pageEvents)
      .values(events.map((event) => eventRow({ pageId, event })))
      .onConflictDoNothing();
  }

  /** The `notified` event of a platform notification: which page, position and person it paged. */
  async findNotified({
    notificationId,
  }: {
    notificationId: string;
  }): Promise<
    { pageId: string; level: number; cycle: number; userId: string } | undefined
  > {
    const [row] = await this.db
      .select()
      .from(schema.pageEvents)
      .where(
        and(
          eq(schema.pageEvents.notificationId, notificationId),
          eq(schema.pageEvents.type, "notified"),
        ),
      )
      .limit(1);
    if (!row || row.level === null || row.cycle === null || !row.userId) {
      return undefined;
    }
    return {
      pageId: row.pageId,
      level: row.level,
      cycle: row.cycle,
      userId: row.userId,
    };
  }

  /**
   * Record what a phone call of a notification reported. At most one event of a
   * type per notification (unique index), so a redelivered outcome returns
   * `false` and records nothing.
   */
  async recordCallEvent({
    page,
    event,
    onWritten,
  }: {
    page: PageRow;
    event: NewPageEvent & {
      type: CallEventType;
      notificationId: string;
    };
    onWritten?: PageWriteHook;
  }): Promise<boolean> {
    const recorded = await this.change({
      onWritten,
      update: async ({ tx }) => {
        const rows = await tx
          .insert(schema.pageEvents)
          .values(eventRow({ pageId: page.id, event }))
          .onConflictDoNothing()
          .returning({ id: schema.pageEvents.id });
        return rows.length > 0 ? page : undefined;
      },
    });
    return recorded !== undefined;
  }

  /**
   * Keep how reaching a notified person went. The first answer of the sender
   * stays: a send repeated later no longer knows what is still on its way.
   */
  async recordDelivery({
    pageId,
    level,
    cycle,
    userId,
    reached,
    awaiting,
  }: {
    pageId: string;
    level: number;
    cycle: number;
    userId: string;
    reached: boolean;
    awaiting: string[];
  }): Promise<void> {
    await this.db
      .update(schema.pageEvents)
      .set({ delivery: mergeDelivery({ patch: { reached, awaiting } }) })
      .where(
        and(
          eq(schema.pageEvents.pageId, pageId),
          eq(schema.pageEvents.type, "notified"),
          eq(schema.pageEvents.level, level),
          eq(schema.pageEvents.cycle, cycle),
          eq(schema.pageEvents.userId, userId),
          sql`NOT COALESCE(${schema.pageEvents.delivery} ? 'awaiting', false)`,
        ),
      );
  }

  /** The phone call of a notification failed for good. */
  async recordCallFailure({
    notificationId,
  }: {
    notificationId: string;
  }): Promise<void> {
    await this.db
      .update(schema.pageEvents)
      .set({ delivery: mergeDelivery({ patch: { callFailed: true } }) })
      .where(
        and(
          eq(schema.pageEvents.notificationId, notificationId),
          eq(schema.pageEvents.type, "notified"),
        ),
      );
  }

  /** What is known about reaching each person notified at a position. */
  async deliveriesAt({
    pageId,
    level,
    cycle,
  }: {
    pageId: string;
    level: number;
    cycle: number;
  }): Promise<Array<schema.NotifiedDelivery | null>> {
    const rows = await this.db
      .select({ delivery: schema.pageEvents.delivery })
      .from(schema.pageEvents)
      .where(
        and(
          eq(schema.pageEvents.pageId, pageId),
          eq(schema.pageEvents.type, "notified"),
          eq(schema.pageEvents.level, level),
          eq(schema.pageEvents.cycle, cycle),
        ),
      );
    return rows.map((row) => row.delivery);
  }

  /**
   * Claim the right to move an open page on NOW, ahead of its timer: a single
   * conditional UPDATE that brings the timer to `now` for the exact position
   * the caller saw. Of any number of racing callers (and the timer itself, which
   * has already passed `next_escalation_at`) exactly one gets the row; the rest
   * get `undefined` and do nothing. The time is the database's, read after the
   * wait for the row: with the callers' own clocks, one that is a moment behind
   * the winner would still find the timer in the future and win too. If the winner dies before it escalates, the
   * timer is overdue and the sweep escalates the page.
   */
  async claimEarlyEscalation({
    id,
    level,
    cycle,
  }: {
    id: string;
    level: number;
    cycle: number;
    /** The caller's clock; only the in-memory store of the tests uses it. */
    now: Date;
  }): Promise<PageRow | undefined> {
    const databaseTime = sql`clock_timestamp() AT TIME ZONE 'UTC'`;
    const [row] = await this.db
      .update(schema.pages)
      .set({ nextEscalationAt: databaseTime, updatedAt: databaseTime })
      .where(
        and(
          eq(schema.pages.id, id),
          eq(schema.pages.status, "open"),
          eq(schema.pages.currentLevel, level),
          eq(schema.pages.cycle, cycle),
          sql`${schema.pages.nextEscalationAt} > ${databaseTime}`,
        ),
      )
      .returning();
    return row;
  }

  async listEvents({ pageId }: { pageId: string }): Promise<PageEventRow[]> {
    return this.db
      .select()
      .from(schema.pageEvents)
      .where(eq(schema.pageEvents.pageId, pageId))
      .orderBy(asc(schema.pageEvents.at), asc(schema.pageEvents.id));
  }

  /** A deleted user's page references are anonymized, not deleted (history stays). */
  async forgetUser({ userId }: { userId: string }): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(schema.pages)
        .set({ openedByUserId: null })
        .where(eq(schema.pages.openedByUserId, userId));
      await tx
        .update(schema.pages)
        .set({ acknowledgedByUserId: null })
        .where(eq(schema.pages.acknowledgedByUserId, userId));
      await tx
        .update(schema.pageEvents)
        .set({ userId: null })
        .where(eq(schema.pageEvents.userId, userId));
    });
  }

  // ===========================================================================
  // "On call changed" baseline
  // ===========================================================================

  async getOnCallState({
    scheduleId,
  }: {
    scheduleId: string;
  }): Promise<{ fingerprint: string; userIds: string[] } | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.scheduleOnCallState)
      .where(eq(schema.scheduleOnCallState.scheduleId, scheduleId));
    return row
      ? { fingerprint: row.fingerprint, userIds: row.userIds }
      : undefined;
  }

  /**
   * Record who is on call now. Returns `"first"` when there was no baseline
   * (nothing to compare), `"changed"` when THIS call changed it (`onChanged`
   * then runs in the same transaction), `"same"` otherwise. The change is a compare-and-set on the old
   * fingerprint, so of N pods checking at once exactly one sees `"changed"`.
   */
  async advanceOnCallState({
    scheduleId,
    fingerprint,
    userIds,
    previous,
    onChanged,
  }: {
    scheduleId: string;
    fingerprint: string;
    userIds: string[];
    previous: { fingerprint: string } | undefined;
    onChanged?: (args: { tx: OncallTransaction }) => Promise<void>;
  }): Promise<"first" | "changed" | "same"> {
    if (!previous) {
      const [inserted] = await this.db
        .insert(schema.scheduleOnCallState)
        .values({ scheduleId, fingerprint, userIds })
        .onConflictDoNothing()
        .returning({ id: schema.scheduleOnCallState.scheduleId });
      return inserted ? "first" : "same";
    }
    if (previous.fingerprint === fingerprint) return "same";
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(schema.scheduleOnCallState)
        .set({ fingerprint, userIds, checkedAt: new Date() })
        .where(
          and(
            eq(schema.scheduleOnCallState.scheduleId, scheduleId),
            eq(schema.scheduleOnCallState.fingerprint, previous.fingerprint),
          ),
        )
        .returning({ id: schema.scheduleOnCallState.scheduleId });
      if (!updated) return "same";
      await onChanged?.({ tx });
      return "changed";
    });
  }

  /** Drop baselines of schedules that are no longer attached anywhere (or deleted). */
  async pruneOnCallState({
    keepScheduleIds,
  }: {
    keepScheduleIds: string[];
  }): Promise<void> {
    await (keepScheduleIds.length === 0
      ? this.db.delete(schema.scheduleOnCallState)
      : this.db
          .delete(schema.scheduleOnCallState)
          .where(
            notInArray(schema.scheduleOnCallState.scheduleId, keepScheduleIds),
          ));
  }

  /** Hide the pages of a deleted system. Returns them. */
  async hideForDeletedSystem({
    systemId,
    at,
  }: {
    systemId: string;
    at: Date;
  }): Promise<PageRow[]> {
    return this.db
      .update(schema.pages)
      .set({ systemDeletedAt: at })
      .where(eq(schema.pages.systemId, systemId))
      .returning();
  }

  /**
   * Delete the pages (and timelines) of deleted systems, once every other tool
   * knows that they are over or `giveUpBefore` has passed: the page is what says
   * where its alert has to be closed.
   */
  async purgeDeletedSystems({
    giveUpBefore,
  }: {
    giveUpBefore: Date;
  }): Promise<number> {
    const waiting = this.db
      .select({ id: schema.pageSyncOutbox.id })
      .from(schema.pageSyncOutbox)
      .where(
        and(
          eq(schema.pageSyncOutbox.pageId, schema.pages.id),
          eq(schema.pageSyncOutbox.status, "pending"),
        ),
      );
    const rows = await this.db
      .delete(schema.pages)
      .where(
        and(
          isNotNull(schema.pages.systemDeletedAt),
          or(
            and(isNull(schema.pages.handoffDueAt), not(exists(waiting))),
            lte(schema.pages.systemDeletedAt, giveUpBefore),
          ),
        ),
      )
      .returning({ id: schema.pages.id });
    return rows.length;
  }
}
