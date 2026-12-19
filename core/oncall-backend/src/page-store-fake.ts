import type { PageEventRow, PageRow, NewPageEvent } from "./page-store";
import { pageDedupeKey } from "./page-store";

/**
 * In-memory stand-in for {@link PageStore} with the same conditional-update
 * semantics (open page per dedupe key, status-guarded transitions, ordered
 * `enterPosition`). For engine tests only; the SQL itself is covered by
 * `paging.it.test.ts`.
 */
export class FakePageStore {
  pages = new Map<string, PageRow>();
  events: PageEventRow[] = [];
  private seq = 0;

  async openPage(input: {
    id: string;
    systemId: string;
    problemId: string | null;
    incidentId: string | null;
    title: string;
    severity: string | null;
    source: string;
    policyId: string | null;
    scheduleId: string | null;
    openedByUserId: string | null;
  }): Promise<{ page: PageRow; created: boolean }> {
    const dedupeKey = pageDedupeKey(input);
    const existing = [...this.pages.values()].find(
      (p) =>
        p.dedupeKey === dedupeKey &&
        (p.status === "open" || p.status === "acknowledged"),
    );
    if (existing) return { page: existing, created: false };
    const row: PageRow = {
      id: input.id,
      systemId: input.systemId,
      problemId: input.problemId,
      incidentId: input.incidentId,
      dedupeKey,
      title: input.title,
      severity: input.severity,
      status: "open",
      source: input.source,
      policyId: input.policyId,
      scheduleId: input.scheduleId,
      currentLevel: 0,
      cycle: 0,
      nextEscalationAt: null,
      openedByUserId: input.openedByUserId,
      openedAt: new Date(),
      acknowledgedAt: null,
      acknowledgedByUserId: null,
      acknowledgedVia: null,
      resolvedAt: null,
      expiredAt: null,
      externalAlertId: null,
      updatedAt: new Date(),
    };
    this.pages.set(row.id, row);
    return { page: row, created: true };
  }

  async getPage({ id }: { id: string }) {
    return this.pages.get(id);
  }

  async activePagesOfProblem({ problemId }: { problemId: string }) {
    return [...this.pages.values()].filter(
      (p) =>
        p.problemId === problemId &&
        (p.status === "open" || p.status === "acknowledged"),
    );
  }

  async activePagesOfIncident({ incidentId }: { incidentId: string }) {
    return [...this.pages.values()].filter(
      (p) =>
        p.incidentId === incidentId &&
        (p.status === "open" || p.status === "acknowledged"),
    );
  }

  async pageIdsNotifiedTo({
    userId,
    pageIds,
  }: {
    userId: string;
    pageIds: string[];
  }) {
    const found = new Set<string>();
    for (const e of this.events) {
      if (
        pageIds.includes(e.pageId) &&
        e.type === "notified" &&
        e.userId === userId
      ) {
        found.add(e.pageId);
      }
    }
    return found;
  }

  async activePagesOfSystem({ systemId }: { systemId: string }) {
    return [...this.pages.values()].filter(
      (p) =>
        p.systemId === systemId &&
        (p.status === "open" || p.status === "acknowledged"),
    );
  }

  async duePages({
    now,
    graceMs,
    limit,
  }: {
    now: Date;
    graceMs: number;
    limit: number;
  }) {
    return [...this.pages.values()]
      .filter(
        (p) =>
          p.status === "open" &&
          p.nextEscalationAt !== null &&
          p.nextEscalationAt.getTime() <= now.getTime() - graceMs,
      )
      .slice(0, limit);
  }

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
  }) {
    const page = this.pages.get(id);
    if (!page || page.status !== "open") return;
    const behind =
      page.cycle < cycle ||
      (page.cycle === cycle && page.currentLevel <= level);
    if (!behind) return;
    page.currentLevel = level;
    page.cycle = cycle;
    page.nextEscalationAt = nextEscalationAt;
    return page;
  }

  async acknowledge({
    id,
    userId,
    via,
    at,
  }: {
    id: string;
    userId: string;
    via: string;
    at: Date;
  }) {
    const page = this.pages.get(id);
    if (!page || page.status !== "open") return;
    page.status = "acknowledged";
    page.acknowledgedAt = at;
    page.acknowledgedByUserId = userId;
    page.acknowledgedVia = via;
    page.nextEscalationAt = null;
    return page;
  }

  async resolve({ id, at }: { id: string; at: Date }) {
    const page = this.pages.get(id);
    if (!page || (page.status !== "open" && page.status !== "acknowledged"))
      return;
    page.status = "resolved";
    page.resolvedAt = at;
    page.nextEscalationAt = null;
    return page;
  }

  async expire({ id, at }: { id: string; at: Date }) {
    const page = this.pages.get(id);
    if (!page || page.status !== "open") return;
    page.status = "expired";
    page.expiredAt = at;
    page.nextEscalationAt = null;
    return page;
  }

  async setExternalAlert({
    id,
    externalAlertId,
  }: {
    id: string;
    externalAlertId: string | null;
  }) {
    const page = this.pages.get(id);
    if (page) page.externalAlertId = externalAlertId;
  }

  async addEvents({
    pageId,
    events,
  }: {
    pageId: string;
    events: NewPageEvent[];
  }) {
    for (const e of events) {
      this.seq += 1;
      this.events.push({
        id: `e${this.seq}`,
        pageId,
        at: e.at ?? new Date(),
        type: e.type,
        level: e.level ?? null,
        cycle: e.cycle ?? null,
        userId: e.userId ?? null,
        channel: e.channel ?? null,
        detail: e.detail ?? null,
        notificationId: e.notificationId ?? null,
      });
    }
  }

  async findNotified({ notificationId }: { notificationId: string }) {
    const row = this.events.find(
      (e) => e.notificationId === notificationId && e.type === "notified",
    );
    if (!row || row.level === null || row.cycle === null || !row.userId) return;
    return {
      pageId: row.pageId,
      level: row.level,
      cycle: row.cycle,
      userId: row.userId,
    };
  }

  async recordCallEvent({
    pageId,
    event,
  }: {
    pageId: string;
    event: NewPageEvent & { notificationId: string };
  }): Promise<boolean> {
    const duplicate = this.events.some(
      (e) =>
        e.notificationId === event.notificationId && e.type === event.type,
    );
    if (duplicate) return false;
    await this.addEvents({ pageId, events: [event] });
    return true;
  }

  async claimEarlyEscalation({
    id,
    level,
    cycle,
    now,
  }: {
    id: string;
    level: number;
    cycle: number;
    now: Date;
  }) {
    const page = this.pages.get(id);
    if (
      !page ||
      page.status !== "open" ||
      page.currentLevel !== level ||
      page.cycle !== cycle ||
      page.nextEscalationAt === null ||
      page.nextEscalationAt.getTime() <= now.getTime()
    ) {
      return;
    }
    page.nextEscalationAt = now;
    return page;
  }

  async listEvents({ pageId }: { pageId: string }) {
    return this.events.filter((e) => e.pageId === pageId);
  }

  eventTypes({ pageId }: { pageId: string }): string[] {
    return this.events.filter((e) => e.pageId === pageId).map((e) => e.type);
  }
}
