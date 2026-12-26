import type {
  Page,
  PageDetail,
  PageSyncLink,
  PageStatus,
  PageSource,
  PageTimelineEvent,
} from "@checkstack/oncall-common";
import type { OnCallDirectory } from "./on-call";
import type { PageEventRow, PageRow, PageStore } from "./page-store";
import type { OncallService } from "./service";

/** Rows to the shapes the API returns, with names resolved in batches. */
export class PageViews {
  constructor(
    private readonly deps: {
      store: PageStore;
      service: OncallService;
      directory: OnCallDirectory;
      /** Where the page is mirrored in external incident systems. */
      syncLinks: (args: { pageId: string }) => Promise<PageSyncLink[]>;
    },
  ) {}

  private async namesFor({
    userIds,
    systemIds,
    policyIds,
  }: {
    userIds: string[];
    systemIds: string[];
    policyIds: string[];
  }) {
    const [users, systems, policies] = await Promise.all([
      this.deps.directory.userNames({ ids: [...new Set(userIds)] }),
      this.deps.directory.systemNames({ ids: [...new Set(systemIds)] }),
      this.deps.service.policyNames({ ids: [...new Set(policyIds)] }),
    ]);
    return { users, systems, policies };
  }

  async toPages({ rows }: { rows: PageRow[] }): Promise<Page[]> {
    if (rows.length === 0) return [];
    const names = await this.namesFor({
      userIds: rows.flatMap((r) =>
        [r.openedByUserId, r.acknowledgedByUserId].filter(
          (id): id is string => id !== null,
        ),
      ),
      systemIds: rows.map((r) => r.systemId),
      policyIds: rows.flatMap((r) => (r.policyId ? [r.policyId] : [])),
    });
    const person = (id: string | null) =>
      id === null ? null : { userId: id, name: names.users.get(id) ?? null };
    return rows.map((r) => ({
      id: r.id,
      systemId: r.systemId,
      systemName: names.systems.get(r.systemId) ?? null,
      problemId: r.problemId,
      incidentId: r.incidentId,
      title: r.title,
      severity: r.severity,
      status: r.status as PageStatus,
      source: r.source as PageSource,
      policyId: r.policyId,
      policyName: r.policyId ? (names.policies.get(r.policyId) ?? null) : null,
      currentLevel: r.currentLevel,
      cycle: r.cycle,
      nextEscalationAt: r.status === "open" ? r.nextEscalationAt : null,
      openedAt: r.openedAt,
      openedBy: person(r.openedByUserId),
      acknowledgedAt: r.acknowledgedAt,
      acknowledgedBy: person(r.acknowledgedByUserId),
      acknowledgedVia: r.acknowledgedVia,
      resolvedAt: r.resolvedAt,
      expiredAt: r.expiredAt,
      // Set per caller by the router (`markNotifiedMe`).
      notifiedMe: false,
    }));
  }

  async toDetail({ row }: { row: PageRow }): Promise<PageDetail> {
    const [page] = await this.toPages({ rows: [row] });
    const events = await this.deps.store.listEvents({ pageId: row.id });
    const names = await this.deps.directory.userNames({
      ids: [...new Set(events.flatMap((e) => (e.userId ? [e.userId] : [])))],
    });
    return {
      page: page!,
      events: events.map((e) => eventOf({ e, names })),
      syncLinks: await this.deps.syncLinks({ pageId: row.id }),
    };
  }
}

function eventOf({
  e,
  names,
}: {
  e: PageEventRow;
  names: Map<string, string | null>;
}): PageTimelineEvent {
  return {
    id: e.id,
    at: e.at,
    type: e.type as PageTimelineEvent["type"],
    level: e.level,
    cycle: e.cycle,
    user: e.userId
      ? { userId: e.userId, name: names.get(e.userId) ?? null }
      : null,
    channel: e.channel,
    detail: e.detail,
  };
}
