import type {
  NewPageEvent,
  PageChange,
  PageEventRow,
  PageRow,
  PageStore,
} from "./page-store";
import { pageDedupeKey } from "./page-store";

/**
 * In-memory stand-in for {@link PageStore} with the same conditional-update
 * semantics (open page per dedupe key, status-guarded transitions, ordered
 * `enterPosition`, and a change that is undone when `onWritten` throws). For
 * engine tests only; the SQL itself is covered by `paging.it.test.ts`.
 */
export class FakePageStore {
  pages = new Map<string, PageRow>();
  events: PageEventRow[] = [];
  private seq = 0;

  /** What a transaction does: undo the change when storing what belongs to it fails. */
  private async change({
    page,
    set,
    events = [],
    onWritten,
  }: PageChange & { page: PageRow; set: Partial<PageRow> }): Promise<PageRow> {
    const before = { ...page };
    const eventCount = this.events.length;
    Object.assign(page, set);
    try {
      await this.addEvents({ pageId: page.id, events });
      await onWritten?.({ tx: {} as never, page: { ...page } });
    } catch (error) {
      Object.assign(page, before);
      this.events.length = eventCount;
      throw error;
    }
    return { ...page };
  }

  async openPage({
    page: input,
    ...change
  }: Parameters<PageStore["openPage"]>[0]): Promise<{
    page: PageRow;
    created: boolean;
  }> {
    const dedupeKey = pageDedupeKey(input);
    const existing = [...this.pages.values()].find(
      (p) =>
        p.dedupeKey === dedupeKey &&
        (p.status === "open" ||
          p.status === "acknowledged" ||
          (input.problemEpisode !== null &&
            p.problemEpisode === input.problemEpisode)),
    );
    if (existing) return { page: { ...existing }, created: false };
    const row: PageRow = {
      ...input,
      dedupeKey,
      status: "open",
      currentLevel: 0,
      cycle: 0,
      nextEscalationAt: null,
      acknowledgedAt: null,
      acknowledgedByUserId: null,
      acknowledgedVia: null,
      resolvedAt: null,
      expiredAt: null,
      externalAlertId: null,
      handoffTarget: null,
      handoffAttempts: 0,
      externalClosedAt: null,
      systemDeletedAt: null,
      updatedAt: new Date(),
    };
    this.pages.set(row.id, row);
    try {
      return {
        page: await this.change({ ...change, page: row, set: {} }),
        created: true,
      };
    } catch (error) {
      this.pages.delete(row.id);
      throw error;
    }
  }

  async pagesOfProblems({ problemIds }: { problemIds: string[] }) {
    return [...this.pages.values()].filter(
      (p) => p.problemId !== null && problemIds.includes(p.problemId),
    );
  }

  async activeProblemPages() {
    return [...this.pages.values()].filter(
      (p) =>
        p.problemId !== null &&
        (p.status === "open" || p.status === "acknowledged"),
    );
  }

  async getPage({ id }: { id: string }) {
    const page = this.pages.get(id);
    return page && { ...page };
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

  async armedPages({ limit }: { limit: number }) {
    return [...this.pages.values()]
      .flatMap((p) =>
        p.status === "open" && p.nextEscalationAt
          ? [{ ...p, nextEscalationAt: p.nextEscalationAt }]
          : [],
      )
      .toSorted((a, b) => a.nextEscalationAt.getTime() - b.nextEscalationAt.getTime())
      .slice(0, limit);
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
          (p.nextEscalationAt ?? p.openedAt).getTime() <=
            now.getTime() - graceMs,
      )
      .slice(0, limit);
  }

  async enterPosition({
    id,
    level,
    cycle,
    nextEscalationAt,
    ...change
  }: Parameters<PageStore["enterPosition"]>[0]) {
    const page = this.pages.get(id);
    if (!page || page.status !== "open") return;
    const behind =
      page.cycle < cycle ||
      (page.cycle === cycle && page.currentLevel < level) ||
      (page.cycle === cycle &&
        page.currentLevel === level &&
        page.nextEscalationAt === null);
    if (!behind) return;
    return this.change({
      ...change,
      page,
      set: { currentLevel: level, cycle, nextEscalationAt },
    });
  }

  async rearm({
    id,
    level,
    cycle,
    now,
    nextEscalationAt,
    ...change
  }: Parameters<PageStore["rearm"]>[0]) {
    const page = this.pages.get(id);
    if (
      !page ||
      page.status !== "open" ||
      page.currentLevel !== level ||
      page.cycle !== cycle ||
      !page.nextEscalationAt ||
      page.nextEscalationAt > now
    )
      return;
    return this.change({ ...change, page, set: { nextEscalationAt } });
  }

  async acknowledge({
    id,
    userId,
    via,
    at,
    ...change
  }: Parameters<PageStore["acknowledge"]>[0]) {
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

  async resolve({ id, at, ...change }: Parameters<PageStore["resolve"]>[0]) {
    return this.end({
      ...change,
      id,
      from: ["open", "acknowledged"],
      at,
      set: { status: "resolved", resolvedAt: at },
    });
  }

  async expire({ id, at, ...change }: Parameters<PageStore["expire"]>[0]) {
    return this.end({
      ...change,
      id,
      from: ["open"],
      at,
      set: { status: "expired", expiredAt: at },
    });
  }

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
    set: Partial<PageRow>;
  }) {
    const page = this.pages.get(id);
    if (!page || !from.includes(page.status)) return;
    const toClose =
      page.externalClosedAt === null &&
      (page.externalAlertId !== null ||
        page.handoffTarget !== null ||
        page.handoffDueAt !== null);
    return this.change({
      ...change,
      page,
      set: {
        ...set,
        nextEscalationAt: null,
        handoffDueAt: toClose ? at : null,
        handoffAttempts: 0,
      },
    });
  }

  async claimHandoff({
    id,
    dueBy,
    leaseUntil,
  }: Parameters<PageStore["claimHandoff"]>[0]) {
    const page = this.pages.get(id);
    if (!page?.handoffDueAt || page.handoffDueAt > dueBy) return;
    return this.change({
      page,
      set: {
        handoffDueAt: leaseUntil,
        handoffAttempts: page.handoffAttempts + 1,
      },
    });
  }

  async setHandoffTarget({
    id,
    target,
  }: Parameters<PageStore["setHandoffTarget"]>[0]) {
    const page = this.pages.get(id);
    if (page) page.handoffTarget = target;
  }

  async finishRaise({
    id,
    externalAlertId,
    now,
    ...change
  }: Parameters<PageStore["finishRaise"]>[0]) {
    const page = this.pages.get(id);
    if (!page) return;
    return this.change({
      ...change,
      page,
      set: {
        externalAlertId,
        externalClosedAt: null,
        handoffAttempts: 0,
        handoffDueAt:
          page.status !== "open" && (externalAlertId || page.handoffTarget)
            ? now
            : null,
      },
    });
  }

  async finishHandoff({
    id,
    leaseUntil,
    closedAt = null,
    dueAt = null,
    ...change
  }: Parameters<PageStore["finishHandoff"]>[0]) {
    const page = this.pages.get(id);
    if (page?.handoffDueAt?.getTime() !== leaseUntil.getTime()) return;
    return this.change({
      ...change,
      page,
      set: { externalClosedAt: closedAt, handoffDueAt: dueAt },
    });
  }

  async dueHandoffs({ before }: Parameters<PageStore["dueHandoffs"]>[0]) {
    return [...this.pages.values()].filter(
      (p) => p.handoffDueAt !== null && p.handoffDueAt <= before,
    );
  }

  async hideForDeletedSystem({
    systemId,
    at,
  }: Parameters<PageStore["hideForDeletedSystem"]>[0]) {
    const pages = [...this.pages.values()].filter(
      (p) => p.systemId === systemId,
    );
    for (const page of pages) page.systemDeletedAt = at;
    return pages;
  }

  async purgeDeletedSystems({
    giveUpBefore,
  }: Parameters<PageStore["purgeDeletedSystems"]>[0]) {
    let purged = 0;
    for (const page of this.pages.values()) {
      if (
        page.systemDeletedAt &&
        (page.handoffDueAt === null || page.systemDeletedAt <= giveUpBefore)
      ) {
        this.pages.delete(page.id);
        purged += 1;
      }
    }
    return purged;
  }

  async addEvents({
    pageId,
    events,
  }: {
    pageId: string;
    events: NewPageEvent[];
  }) {
    for (const e of events) {
      const known = this.events.some(
        (other) =>
          e.notificationId &&
          other.notificationId === e.notificationId &&
          other.type === e.type,
      );
      if (known) continue;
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
        delivery: null,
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
    page,
    event,
    onWritten,
  }: Parameters<PageStore["recordCallEvent"]>[0]): Promise<boolean> {
    const duplicate = this.events.some(
      (e) => e.notificationId === event.notificationId && e.type === event.type,
    );
    if (duplicate) return false;
    await this.change({
      page: this.pages.get(page.id) ?? page,
      set: {},
      events: [event],
      onWritten,
    });
    return true;
  }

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
  }) {
    for (const event of this.notifiedAt({ pageId, level, cycle })) {
      if (event.userId !== userId) continue;
      if (event.delivery?.awaiting) continue;
      event.delivery = { ...event.delivery, reached, awaiting };
    }
  }

  async recordCallFailure({ notificationId }: { notificationId: string }) {
    for (const event of this.events) {
      if (event.type !== "notified") continue;
      if (event.notificationId !== notificationId) continue;
      event.delivery = { ...event.delivery, callFailed: true };
    }
  }

  async deliveriesAt(position: {
    pageId: string;
    level: number;
    cycle: number;
  }) {
    return this.notifiedAt(position).map((event) => event.delivery);
  }

  private notifiedAt({
    pageId,
    level,
    cycle,
  }: {
    pageId: string;
    level: number;
    cycle: number;
  }) {
    return this.events.filter(
      (event) =>
        event.type === "notified" &&
        event.pageId === pageId &&
        event.level === level &&
        event.cycle === cycle,
    );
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
