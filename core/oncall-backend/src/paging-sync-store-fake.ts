import type {
  PagingSyncStore,
  SyncLinkRow,
  SyncOutboxRow,
  SyncTargetRow,
} from "./paging-sync-store";
import type { PageRow } from "./page-store";

/**
 * In-memory stand-in for {@link PagingSyncStore} with the same semantics
 * (ordered outbox, lease claims, links unique per page and target). For engine
 * tests only; the SQL itself is covered by `paging-sync.it.test.ts`.
 */
export class FakePagingSyncStore {
  targets = new Map<string, SyncTargetRow>();
  outbox: SyncOutboxRow[] = [];
  links: SyncLinkRow[] = [];
  /** Pages the fake joins `openLinks` against (set by the test). */
  pages: Map<string, PageRow> = new Map();
  private seq = 0;
  private ids = 0;

  addTarget(
    input: Partial<SyncTargetRow> & Pick<SyncTargetRow, "providerId">,
  ): SyncTargetRow {
    this.ids += 1;
    const row: SyncTargetRow = {
      id: `t${this.ids}`,
      name: `Target ${this.ids}`,
      connectionRef: "conn-1",
      externalServiceId: null,
      enabled: true,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      ...input,
    };
    this.targets.set(row.id, row);
    return row;
  }

  async listTargets() {
    return [...this.targets.values()].toSorted((a, b) =>
      a.name.localeCompare(b.name),
    );
  }
  async getTarget({ id }: { id: string }) {
    return this.targets.get(id);
  }
  async createTarget(input: {
    name: string;
    providerId: string;
    connectionRef: string;
    externalServiceId: string | null;
    enabled: boolean;
  }) {
    if ([...this.targets.values()].some((t) => t.name === input.name)) {
      throw Object.assign(new Error("duplicate key"), { code: "23505" });
    }
    return this.addTarget(input);
  }
  async updateTarget({
    id,
    patch,
  }: {
    id: string;
    patch: Partial<SyncTargetRow>;
  }) {
    const row = this.targets.get(id);
    if (!row) return;
    Object.assign(row, patch);
    return row;
  }
  async deleteTarget({ id }: { id: string }) {
    const had = this.targets.delete(id);
    this.outbox = this.outbox.filter((r) => r.targetId !== id);
    this.links = this.links.filter((l) => l.targetId !== id);
    return had;
  }

  async enqueue({
    pageId,
    type,
    payload,
    exceptProviderId = null,
  }: {
    pageId: string;
    type: string;
    payload: Record<string, unknown>;
    exceptProviderId?: string | null;
  }) {
    const rows = [...this.targets.values()]
      .filter((t) => t.enabled && t.providerId !== exceptProviderId)
      .map((target) => {
        this.seq += 1;
        const row: SyncOutboxRow = {
          id: `o${this.seq}`,
          seq: this.seq,
          pageId,
          targetId: target.id,
          type,
          payload,
          status: "pending",
          attempts: 0,
          lastError: null,
          leaseUntil: null,
          createdAt: new Date(),
          deliveredAt: null,
        };
        this.outbox.push(row);
        return row;
      });
    return rows.map((r) => ({ id: r.id, targetId: r.targetId }));
  }

  async nextPending({
    pageId,
    targetId,
  }: {
    pageId: string;
    targetId: string;
  }) {
    return this.outbox
      .filter(
        (r) =>
          r.pageId === pageId &&
          r.targetId === targetId &&
          r.status === "pending",
      )
      .toSorted((a, b) => a.seq - b.seq)[0];
  }

  async claim({
    id,
    now,
    leaseMs,
  }: {
    id: string;
    now: Date;
    leaseMs: number;
  }) {
    const row = this.outbox.find((r) => r.id === id);
    if (!row || row.status !== "pending") return;
    if (row.leaseUntil && row.leaseUntil >= now) return;
    row.leaseUntil = new Date(now.getTime() + leaseMs);
    row.attempts += 1;
    return { ...row };
  }

  async markDelivered({ id, at }: { id: string; at: Date }) {
    const row = this.outbox.find((r) => r.id === id);
    if (row)
      Object.assign(row, {
        status: "delivered",
        deliveredAt: at,
        leaseUntil: null,
        lastError: null,
      });
  }
  async markRetry({ id, error }: { id: string; error: string }) {
    const row = this.outbox.find((r) => r.id === id);
    if (row) Object.assign(row, { leaseUntil: null, lastError: error });
  }
  async markFinal({
    id,
    status,
    error = null,
    at,
  }: {
    id: string;
    status: "failed" | "skipped";
    error?: string | null;
    at: Date;
  }) {
    const row = this.outbox.find((r) => r.id === id);
    if (row) {
      Object.assign(row, {
        status,
        leaseUntil: null,
        lastError: error,
        deliveredAt: status === "skipped" ? at : null,
      });
    }
  }

  async stalledPairs({
    olderThan,
    now,
    limit,
  }: {
    olderThan: Date;
    now: Date;
    limit: number;
  }) {
    const seen = new Map<string, { pageId: string; targetId: string }>();
    for (const row of this.outbox) {
      if (row.status !== "pending" || row.createdAt >= olderThan) continue;
      if (row.leaseUntil && row.leaseUntil >= now) continue;
      seen.set(`${row.pageId}|${row.targetId}`, {
        pageId: row.pageId,
        targetId: row.targetId,
      });
    }
    return [...seen.values()].slice(0, limit);
  }

  async getLink({ pageId, targetId }: { pageId: string; targetId: string }) {
    return this.links.find(
      (l) => l.pageId === pageId && l.targetId === targetId,
    );
  }
  async saveLink({
    pageId,
    target,
    externalId,
    externalUrl,
  }: {
    pageId: string;
    target: Pick<SyncTargetRow, "id" | "providerId">;
    externalId: string;
    externalUrl: string | null;
  }) {
    const existing = await this.getLink({ pageId, targetId: target.id });
    if (existing) {
      Object.assign(existing, { externalId, externalUrl });
      return;
    }
    this.ids += 1;
    this.links.push({
      id: `l${this.ids}`,
      pageId,
      targetId: target.id,
      providerId: target.providerId,
      externalId,
      externalUrl,
      createdAt: new Date(),
    });
  }
  async linksByExternalId({
    providerId,
    externalId,
  }: {
    providerId: string;
    externalId: string;
  }) {
    return this.links
      .filter((l) => l.providerId === providerId && l.externalId === externalId)
      .map((l) => ({
        ...l,
        connectionRef: this.targets.get(l.targetId)?.connectionRef ?? "",
      }));
  }
  async openLinks({
    providerId,
    limit,
  }: {
    providerId: string;
    limit: number;
  }) {
    return this.links
      .filter((l) => {
        const status = this.pages.get(l.pageId)?.status;
        return (
          l.providerId === providerId &&
          (status === "open" || status === "acknowledged")
        );
      })
      .slice(0, limit)
      .map((l) => ({
        externalId: l.externalId,
        connectionId: this.targets.get(l.targetId)?.connectionRef ?? "",
      }));
  }
  async syncStateOfPage({ pageId }: { pageId: string }) {
    const targetIds = [
      ...new Set(
        this.outbox.filter((r) => r.pageId === pageId).map((r) => r.targetId),
      ),
    ];
    return targetIds.flatMap((targetId) => {
      const target = this.targets.get(targetId);
      if (!target) return [];
      const rows = this.outbox.filter(
        (r) => r.pageId === pageId && r.targetId === targetId,
      );
      return [
        {
          target,
          link: this.links.find(
            (l) => l.pageId === pageId && l.targetId === targetId,
          ),
          pending: rows.filter((r) => r.status === "pending").length,
          failed: rows.filter((r) => r.status === "failed").length,
          lastError:
            rows.findLast((r) => r.lastError !== null)?.lastError ?? null,
        },
      ];
    });
  }
}

/** A fake typed as the real store, for wiring into the services under test. */
export const asPagingSyncStore = (fake: FakePagingSyncStore): PagingSyncStore =>
  fake as unknown as PagingSyncStore;
