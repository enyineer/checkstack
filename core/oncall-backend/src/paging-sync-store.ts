import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import type { OncallTransaction } from "./service";

type Db = SafeDatabase<typeof schema>;

export type SyncTargetRow = typeof schema.pagingSyncTargets.$inferSelect;
export type SyncOutboxRow = typeof schema.pageSyncOutbox.$inferSelect;
export type SyncLinkRow = typeof schema.pageExternalLinks.$inferSelect;

/** The lifecycle events that are mirrored. Open: a later release may add more. */
export const SYNC_EVENT_TYPES = [
  "opened",
  "escalated",
  "acknowledged",
  "resolved",
  "expired",
] as const;
export type SyncEventType = (typeof SYNC_EVENT_TYPES)[number];

/**
 * Event-time facts the page row cannot give later. All JSON-safe; stored in
 * the outbox row, so it parses tolerantly (a row written by a newer release
 * may carry more).
 */
export const SyncEventPayloadSchema = z.object({
  at: z.string().max(40),
  level: z.number().int().optional(),
  cycle: z.number().int().optional(),
  userId: z.string().max(200).optional(),
  via: z.string().max(40).optional(),
});
export type SyncEventPayload = z.infer<typeof SyncEventPayloadSchema>;

/**
 * Durable state of the page sync: the targets, where each page lives in the
 * external system, and the ordered outbox. Every transition is a conditional
 * UPDATE, so two pods racing on one row cannot both win.
 */
export class PagingSyncStore {
  constructor(private readonly db: Db) {}

  // ===========================================================================
  // Targets
  // ===========================================================================

  async listTargets(): Promise<SyncTargetRow[]> {
    return this.db
      .select()
      .from(schema.pagingSyncTargets)
      .orderBy(asc(schema.pagingSyncTargets.name));
  }

  async getTarget({ id }: { id: string }): Promise<SyncTargetRow | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.pagingSyncTargets)
      .where(eq(schema.pagingSyncTargets.id, id));
    return row;
  }

  async createTarget({
    name,
    providerId,
    connectionRef,
    externalServiceId,
    enabled,
  }: {
    name: string;
    providerId: string;
    connectionRef: string;
    externalServiceId: string | null;
    enabled: boolean;
  }): Promise<SyncTargetRow> {
    const [row] = await this.db
      .insert(schema.pagingSyncTargets)
      .values({
        id: crypto.randomUUID(),
        name,
        providerId,
        connectionRef,
        externalServiceId,
        enabled,
      })
      .returning();
    if (!row) throw new Error("Failed to save the target");
    return row;
  }

  async updateTarget({
    id,
    patch,
  }: {
    id: string;
    patch: Partial<
      Pick<
        SyncTargetRow,
        "name" | "connectionRef" | "externalServiceId" | "enabled"
      >
    >;
  }): Promise<SyncTargetRow | undefined> {
    const [row] = await this.db
      .update(schema.pagingSyncTargets)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.pagingSyncTargets.id, id))
      .returning();
    return row;
  }

  /** Delete a target; its links and waiting deliveries go with it (cascade). */
  async deleteTarget({ id }: { id: string }): Promise<boolean> {
    const rows = await this.db
      .delete(schema.pagingSyncTargets)
      .where(eq(schema.pagingSyncTargets.id, id))
      .returning({ id: schema.pagingSyncTargets.id });
    return rows.length > 0;
  }

  // ===========================================================================
  // Outbox
  // ===========================================================================

  /**
   * Queue one event for every enabled target (except `exceptProviderId`, the
   * system the event came FROM, which already knows). Returns the rows so the
   * caller can schedule their delivery.
   */
  async enqueue({
    pageId,
    type,
    payload,
    exceptProviderId = null,
    tx,
  }: {
    pageId: string;
    type: SyncEventType;
    payload: SyncEventPayload;
    exceptProviderId?: string | null;
    /** The transaction of the page change the event reports. */
    tx?: OncallTransaction;
  }): Promise<Array<{ id: string; targetId: string }>> {
    const db = tx ?? this.db;
    const targets = await db
      .select({
        id: schema.pagingSyncTargets.id,
        providerId: schema.pagingSyncTargets.providerId,
      })
      .from(schema.pagingSyncTargets)
      .where(eq(schema.pagingSyncTargets.enabled, true));
    const selected = targets.filter((t) => t.providerId !== exceptProviderId);
    if (selected.length === 0) return [];
    const rows = selected.map((target) => ({
      id: crypto.randomUUID(),
      pageId,
      targetId: target.id,
      type,
      payload: { ...payload },
    }));
    await db.insert(schema.pageSyncOutbox).values(rows);
    return rows.map((row) => ({ id: row.id, targetId: row.targetId }));
  }

  /** The oldest undelivered row of a page and target (the next to deliver). */
  async nextPending({
    pageId,
    targetId,
  }: {
    pageId: string;
    targetId: string;
  }): Promise<SyncOutboxRow | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.pageSyncOutbox)
      .where(
        and(
          eq(schema.pageSyncOutbox.pageId, pageId),
          eq(schema.pageSyncOutbox.targetId, targetId),
          eq(schema.pageSyncOutbox.status, "pending"),
        ),
      )
      .orderBy(asc(schema.pageSyncOutbox.seq))
      .limit(1);
    return row;
  }

  /**
   * Take the lease on a row (and count the attempt). Undefined when another
   * worker holds a live lease or the row is no longer pending: a duplicate job
   * does nothing.
   */
  async claim({
    id,
    now,
    leaseMs,
  }: {
    id: string;
    now: Date;
    leaseMs: number;
  }): Promise<SyncOutboxRow | undefined> {
    const [row] = await this.db
      .update(schema.pageSyncOutbox)
      .set({
        leaseUntil: new Date(now.getTime() + leaseMs),
        attempts: sql`${schema.pageSyncOutbox.attempts} + 1`,
      })
      .where(
        and(
          eq(schema.pageSyncOutbox.id, id),
          eq(schema.pageSyncOutbox.status, "pending"),
          or(
            isNull(schema.pageSyncOutbox.leaseUntil),
            lt(schema.pageSyncOutbox.leaseUntil, now),
          ),
        ),
      )
      .returning();
    return row;
  }

  async markDelivered({ id, at }: { id: string; at: Date }): Promise<void> {
    await this.db
      .update(schema.pageSyncOutbox)
      .set({
        status: "delivered",
        deliveredAt: at,
        leaseUntil: null,
        lastError: null,
      })
      .where(eq(schema.pageSyncOutbox.id, id));
  }

  /** The delivery failed; release the lease so the retry can claim it. */
  async markRetry({ id, error }: { id: string; error: string }): Promise<void> {
    await this.db
      .update(schema.pageSyncOutbox)
      .set({ leaseUntil: null, lastError: error })
      .where(eq(schema.pageSyncOutbox.id, id));
  }

  /** `failed` (gave up) or `skipped` (the target is disabled): a final state. */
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
  }): Promise<void> {
    await this.db
      .update(schema.pageSyncOutbox)
      .set({
        status,
        leaseUntil: null,
        lastError: error,
        deliveredAt: status === "skipped" ? at : null,
      })
      .where(eq(schema.pageSyncOutbox.id, id));
  }

  /**
   * Pairs (page, target) with pending rows nobody has leased for a while: the
   * sweep re-enqueues their drain job (a lost queue job must not strand an
   * event).
   */
  async stalledPairs({
    olderThan,
    now,
    limit,
  }: {
    olderThan: Date;
    now: Date;
    limit: number;
  }): Promise<Array<{ pageId: string; targetId: string }>> {
    return this.db
      .selectDistinct({
        pageId: schema.pageSyncOutbox.pageId,
        targetId: schema.pageSyncOutbox.targetId,
      })
      .from(schema.pageSyncOutbox)
      .where(
        and(
          eq(schema.pageSyncOutbox.status, "pending"),
          lt(schema.pageSyncOutbox.createdAt, olderThan),
          or(
            isNull(schema.pageSyncOutbox.leaseUntil),
            lt(schema.pageSyncOutbox.leaseUntil, now),
          ),
        ),
      )
      .limit(limit);
  }

  // ===========================================================================
  // Links
  // ===========================================================================

  async getLink({
    pageId,
    targetId,
  }: {
    pageId: string;
    targetId: string;
  }): Promise<SyncLinkRow | undefined> {
    const [row] = await this.db
      .select()
      .from(schema.pageExternalLinks)
      .where(
        and(
          eq(schema.pageExternalLinks.pageId, pageId),
          eq(schema.pageExternalLinks.targetId, targetId),
        ),
      );
    return row;
  }

  /** Remember where the page lives externally (the first sync); idempotent. */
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
  }): Promise<void> {
    await this.db
      .insert(schema.pageExternalLinks)
      .values({
        id: crypto.randomUUID(),
        pageId,
        targetId: target.id,
        providerId: target.providerId,
        externalId,
        externalUrl,
      })
      .onConflictDoUpdate({
        target: [
          schema.pageExternalLinks.pageId,
          schema.pageExternalLinks.targetId,
        ],
        set: { externalId, externalUrl },
      });
  }

  /** The links of an external id of a provider (inbound callbacks). */
  async linksByExternalId({
    providerId,
    externalId,
  }: {
    providerId: string;
    externalId: string;
  }): Promise<Array<SyncLinkRow & { connectionRef: string }>> {
    const rows = await this.db
      .select({
        link: schema.pageExternalLinks,
        connectionRef: schema.pagingSyncTargets.connectionRef,
      })
      .from(schema.pageExternalLinks)
      .innerJoin(
        schema.pagingSyncTargets,
        eq(schema.pagingSyncTargets.id, schema.pageExternalLinks.targetId),
      )
      .where(
        and(
          eq(schema.pageExternalLinks.providerId, providerId),
          eq(schema.pageExternalLinks.externalId, externalId),
        ),
      );
    return rows.map((row) => ({
      ...row.link,
      connectionRef: row.connectionRef,
    }));
  }

  /** Links of pages still open or acknowledged (for a provider that polls). */
  async openLinks({
    providerId,
    limit,
  }: {
    providerId: string;
    limit: number;
  }): Promise<Array<{ externalId: string; connectionId: string }>> {
    const rows = await this.db
      .select({
        externalId: schema.pageExternalLinks.externalId,
        connectionId: schema.pagingSyncTargets.connectionRef,
      })
      .from(schema.pageExternalLinks)
      .innerJoin(
        schema.pagingSyncTargets,
        eq(schema.pagingSyncTargets.id, schema.pageExternalLinks.targetId),
      )
      .innerJoin(
        schema.pages,
        eq(schema.pages.id, schema.pageExternalLinks.pageId),
      )
      .where(
        and(
          eq(schema.pageExternalLinks.providerId, providerId),
          inArray(schema.pages.status, ["open", "acknowledged"]),
        ),
      )
      .orderBy(asc(schema.pageExternalLinks.createdAt))
      .limit(limit);
    return rows;
  }

  /** Per target: the link and the state of the page's deliveries (page detail). */
  async syncStateOfPage({ pageId }: { pageId: string }): Promise<
    Array<{
      target: SyncTargetRow;
      link: SyncLinkRow | undefined;
      pending: number;
      failed: number;
      lastError: string | null;
    }>
  > {
    const [targets, links, outbox] = await Promise.all([
      this.db
        .selectDistinct({ target: schema.pagingSyncTargets })
        .from(schema.pageSyncOutbox)
        .innerJoin(
          schema.pagingSyncTargets,
          eq(schema.pagingSyncTargets.id, schema.pageSyncOutbox.targetId),
        )
        .where(eq(schema.pageSyncOutbox.pageId, pageId)),
      this.db
        .select()
        .from(schema.pageExternalLinks)
        .where(eq(schema.pageExternalLinks.pageId, pageId)),
      this.db
        .select({
          targetId: schema.pageSyncOutbox.targetId,
          status: schema.pageSyncOutbox.status,
          lastError: schema.pageSyncOutbox.lastError,
          seq: schema.pageSyncOutbox.seq,
        })
        .from(schema.pageSyncOutbox)
        .where(eq(schema.pageSyncOutbox.pageId, pageId))
        .orderBy(asc(schema.pageSyncOutbox.seq)),
    ]);
    return targets.map(({ target }) => {
      const rows = outbox.filter((row) => row.targetId === target.id);
      const withError = rows.filter((row) => row.lastError !== null);
      return {
        target,
        link: links.find((link) => link.targetId === target.id),
        pending: rows.filter((row) => row.status === "pending").length,
        failed: rows.filter((row) => row.status === "failed").length,
        lastError: withError.at(-1)?.lastError ?? null,
      };
    });
  }
}
