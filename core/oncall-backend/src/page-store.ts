import { and, asc, desc, eq, inArray, lte, notInArray, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type {
  PageAckVia,
  PageEventType,
  PageSource,
} from "@checkstack/oncall-common";
import * as schema from "./schema";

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


/**
 * Durable page state. Every transition is a conditional UPDATE (`WHERE status`
 * and, for escalation, the position the caller saw), so two pods racing on the
 * same page can never both win; the loser gets `false` / `undefined` and does
 * nothing.
 */
export class PageStore {
  constructor(private readonly db: Db) {}

  /**
   * Insert a new open page, or return the active one of the same system and
   * problem (`created: false`).
   */
  async openPage({
    id,
    systemId,
    problemId,
    incidentId,
    title,
    severity,
    source,
    policyId,
    scheduleId,
    openedByUserId,
  }: {
    id: string;
    systemId: string;
    problemId: string | null;
    incidentId: string | null;
    title: string;
    severity: string | null;
    source: PageSource;
    policyId: string | null;
    scheduleId: string | null;
    openedByUserId: string | null;
  }): Promise<{ page: PageRow; created: boolean }> {
    const dedupeKey = pageDedupeKey({ systemId, problemId });
    const [inserted] = await this.db
      .insert(schema.pages)
      .values({
        id,
        systemId,
        problemId,
        incidentId,
        dedupeKey,
        title,
        severity,
        source,
        policyId,
        scheduleId,
        openedByUserId,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted) return { page: inserted, created: true };
    const [existing] = await this.db
      .select()
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.dedupeKey, dedupeKey),
          inArray(schema.pages.status, ["open", "acknowledged"]),
        ),
      )
      .limit(1);
    if (!existing) {
      // The active page closed between the insert and the read: retry once.
      return this.openPage({
        id,
        systemId,
        problemId,
        incidentId,
        title,
        severity,
        source,
        policyId,
        scheduleId,
        openedByUserId,
      });
    }
    return { page: existing, created: false };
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
    const statusFilter =
      filter === "active"
        ? inArray(schema.pages.status, ["open", "acknowledged"])
        : filter === "history"
          ? inArray(schema.pages.status, ["resolved", "expired"])
          : undefined;
    const systemFilter =
      systemIds === undefined
        ? undefined
        : systemIds.length === 0
          ? sql`false`
          : inArray(schema.pages.systemId, systemIds);
    return this.db
      .select()
      .from(schema.pages)
      .where(and(statusFilter, systemFilter))
      .orderBy(desc(schema.pages.openedAt), desc(schema.pages.id))
      .limit(limit);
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
          inArray(schema.pages.status, ["open", "acknowledged"]),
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
          inArray(schema.pages.status, ["open", "acknowledged"]),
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
          inArray(schema.pages.status, ["open", "acknowledged"]),
        ),
      );
  }

  /** Open pages whose escalation timer is overdue (the sweep's backstop). */
  async duePages({
    now,
    graceMs,
    limit,
  }: {
    now: Date;
    graceMs: number;
    limit: number;
  }): Promise<PageRow[]> {
    return this.db
      .select()
      .from(schema.pages)
      .where(
        and(
          eq(schema.pages.status, "open"),
          lte(schema.pages.nextEscalationAt, new Date(now.getTime() - graceMs)),
        ),
      )
      .orderBy(asc(schema.pages.nextEscalationAt))
      .limit(limit);
  }

  /**
   * Move an open page to a position and arm its timer. Conditional on the page
   * still being open and not already past that position, so a retried or
   * duplicated step is harmless. Returns the page, or undefined when it no
   * longer applies.
   */
  async enterPosition({
    id,
    level,
    cycle,
    nextEscalationAt,
  }: {
    id: string;
    level: number;
    cycle: number;
    nextEscalationAt: Date;
  }): Promise<PageRow | undefined> {
    const [row] = await this.db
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
          // Not past (level, cycle): a position is ordered by cycle, then level.
          sql`(${schema.pages.cycle}, ${schema.pages.currentLevel}) <= (${cycle}, ${level})`,
        ),
      )
      .returning();
    return row;
  }

  /** open -> acknowledged. False when the page was not open. */
  async acknowledge({
    id,
    userId,
    via,
    at,
  }: {
    id: string;
    userId: string;
    via: PageAckVia;
    at: Date;
  }): Promise<PageRow | undefined> {
    const [row] = await this.db
      .update(schema.pages)
      .set({
        status: "acknowledged",
        acknowledgedAt: at,
        acknowledgedByUserId: userId,
        acknowledgedVia: via,
        nextEscalationAt: null,
        updatedAt: at,
      })
      .where(and(eq(schema.pages.id, id), eq(schema.pages.status, "open")))
      .returning();
    return row;
  }

  /** open|acknowledged -> resolved. */
  async resolve({
    id,
    at,
  }: {
    id: string;
    at: Date;
  }): Promise<PageRow | undefined> {
    const [row] = await this.db
      .update(schema.pages)
      .set({
        status: "resolved",
        resolvedAt: at,
        nextEscalationAt: null,
        updatedAt: at,
      })
      .where(
        and(
          eq(schema.pages.id, id),
          inArray(schema.pages.status, ["open", "acknowledged"]),
        ),
      )
      .returning();
    return row;
  }

  /** open -> expired (nobody answered). */
  async expire({
    id,
    at,
  }: {
    id: string;
    at: Date;
  }): Promise<PageRow | undefined> {
    const [row] = await this.db
      .update(schema.pages)
      .set({
        status: "expired",
        expiredAt: at,
        nextEscalationAt: null,
        updatedAt: at,
      })
      .where(and(eq(schema.pages.id, id), eq(schema.pages.status, "open")))
      .returning();
    return row;
  }

  async setExternalAlert({
    id,
    externalAlertId,
  }: {
    id: string;
    externalAlertId: string | null;
  }): Promise<void> {
    await this.db
      .update(schema.pages)
      .set({ externalAlertId })
      .where(eq(schema.pages.id, id));
  }

  async addEvents({
    pageId,
    events,
  }: {
    pageId: string;
    events: NewPageEvent[];
  }): Promise<void> {
    if (events.length === 0) return;
    await this.db.insert(schema.pageEvents).values(
      events.map((event) => ({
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
      })),
    );
  }

  /** The `notified` event of a platform notification: which page, position and person it paged. */
  async findNotified({
    notificationId,
  }: {
    notificationId: string;
  }): Promise<
    | { pageId: string; level: number; cycle: number; userId: string }
    | undefined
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
    pageId,
    event,
  }: {
    pageId: string;
    event: NewPageEvent & {
      type: CallEventType;
      notificationId: string;
    };
  }): Promise<boolean> {
    const rows = await this.db
      .insert(schema.pageEvents)
      .values({
        id: crypto.randomUUID(),
        pageId,
        at: event.at ?? new Date(),
        type: event.type,
        level: event.level ?? null,
        cycle: event.cycle ?? null,
        userId: event.userId ?? null,
        channel: event.channel ?? null,
        detail: event.detail ?? null,
        notificationId: event.notificationId,
      })
      .onConflictDoNothing()
      .returning({ id: schema.pageEvents.id });
    return rows.length > 0;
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
   * (nothing to compare), `"changed"` when THIS call changed it (the caller
   * emits), `"same"` otherwise. The change is a compare-and-set on the old
   * fingerprint, so of N pods checking at once exactly one sees `"changed"`.
   */
  async advanceOnCallState({
    scheduleId,
    fingerprint,
    userIds,
    previous,
  }: {
    scheduleId: string;
    fingerprint: string;
    userIds: string[];
    previous: { fingerprint: string } | undefined;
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
    const [updated] = await this.db
      .update(schema.scheduleOnCallState)
      .set({ fingerprint, userIds, checkedAt: new Date() })
      .where(
        and(
          eq(schema.scheduleOnCallState.scheduleId, scheduleId),
          eq(schema.scheduleOnCallState.fingerprint, previous.fingerprint),
        ),
      )
      .returning({ id: schema.scheduleOnCallState.scheduleId });
    return updated ? "changed" : "same";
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

  /** A deleted system takes its pages (and their timelines) with it. */
  async deleteForSystem({ systemId }: { systemId: string }): Promise<number> {
    const rows = await this.db
      .delete(schema.pages)
      .where(eq(schema.pages.systemId, systemId))
      .returning({ id: schema.pages.id });
    return rows.length;
  }
}
