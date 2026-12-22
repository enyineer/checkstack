import { extractErrorMessage, resolveText } from "@checkstack/common";
import { OUTWARD_STALE_AFTER_SECONDS, isStale } from "@checkstack/backend-api";
import type {
  PageSyncEvent,
  PageSyncPage,
} from "@checkstack/oncall-backend-api";
import type { PageRow, PageStore } from "./page-store";
import type { PagingSyncProviderRegistry } from "./paging-sync-providers";
import {
  SyncEventPayloadSchema,
  type PagingSyncStore,
  type SyncEventPayload,
  type SyncEventType,
  type SyncOutboxRow,
  type SyncTargetRow,
} from "./paging-sync-store";

/** Delivery attempts of one event before it is given up on (and the page timeline says so). */
export const SYNC_MAX_ATTEMPTS = 8;
/** How long one worker owns a delivery; a crashed worker's row is claimable after it. */
export const SYNC_LEASE_MS = 120_000;
/** A pending row nobody leased for this long is re-enqueued by the sweep. */
export const SYNC_SWEEP_AFTER_MS = 90_000;
/** Longest error text kept on a row and shown on the timeline. */
const MAX_ERROR_CHARS = 400;

export interface PagingSyncDeps {
  store: PagingSyncStore;
  providers: PagingSyncProviderRegistry;
  pageStore: Pick<PageStore, "getPage" | "addEvents">;
  systemName(args: { systemId: string }): Promise<string | null>;
  userNames(args: { ids: string[] }): Promise<Map<string, string | null>>;
  /** Absolute link to a page in Checkstack, or null when the instance has no public URL. */
  pageUrl(args: { pageId: string }): string | null;
  /** Enqueue the delivery job of a page and target (idempotent per row). */
  schedule(args: {
    pageId: string;
    targetId: string;
    rowId: string;
    delaySeconds: number;
  }): Promise<void>;
  logger: { warn(message: string): void; error(message: string): void };
  now?: () => Date;
}

/** Thrown out of a delivery job so the queue retries it. The message is safe to log. */
export class SyncDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncDeliveryError";
  }
}

function eventOf({ row }: { row: SyncOutboxRow }): PageSyncEvent | undefined {
  const parsed = SyncEventPayloadSchema.safeParse(row.payload);
  if (!parsed.success) return undefined;
  const payload = parsed.data;
  const at = new Date(payload.at);
  switch (row.type as SyncEventType) {
    case "opened": {
      return { type: "opened", at };
    }
    case "escalated": {
      return {
        type: "escalated",
        at,
        level: payload.level ?? 0,
        cycle: payload.cycle ?? 0,
      };
    }
    case "acknowledged": {
      return {
        type: "acknowledged",
        at,
        by: null,
        via: payload.via ?? "ui",
      };
    }
    case "resolved": {
      return { type: "resolved", at };
    }
    case "expired": {
      return { type: "expired", at };
    }
    default: {
      return undefined;
    }
  }
}

/**
 * Mirrors the page lifecycle to the paging-sync targets.
 *
 * Scale: every event is a row in the Postgres outbox (shared by all pods) and a
 * queue job per row. A job drains the rows of one page and target IN ORDER;
 * the row lease (`claim`) means two pods never deliver the same row at once; a
 * sweep re-enqueues rows whose job was lost. Delivery is at least once, so
 * providers dedupe on `idempotencyKey` and on the link.
 *
 * Failures are never swallowed: a failed delivery is recorded on the row
 * (attempts, last error), shown on the page timeline (`sync_failed`) and thrown
 * back to the queue for a retry; after {@link SYNC_MAX_ATTEMPTS} the row is
 * marked failed, the timeline says so, and later events still go out.
 */
export class PagingSyncService {
  constructor(private readonly deps: PagingSyncDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  /**
   * Queue one lifecycle event for every enabled target. Never throws: the page
   * transition it follows already happened. A queueing failure is logged and
   * put on the page timeline.
   */
  async record({
    pageId,
    type,
    payload,
    exceptProviderId = null,
  }: {
    pageId: string;
    type: SyncEventType;
    payload: Omit<SyncEventPayload, "at"> & { at?: Date };
    exceptProviderId?: string | null;
  }): Promise<void> {
    try {
      const rows = await this.deps.store.enqueue({
        pageId,
        type,
        payload: { ...payload, at: (payload.at ?? this.now()).toISOString() },
        exceptProviderId,
      });
      for (const row of rows) {
        try {
          await this.deps.schedule({
            pageId,
            targetId: row.targetId,
            rowId: row.id,
            delaySeconds: 0,
          });
        } catch (error) {
          // The row is durable; the sweep re-enqueues it.
          this.deps.logger.warn(
            `Could not enqueue the page sync of ${pageId}; the sweep will retry: ${extractErrorMessage(error)}`,
          );
        }
      }
    } catch (error) {
      const message = extractErrorMessage(error, "unknown error").slice(
        0,
        MAX_ERROR_CHARS,
      );
      this.deps.logger.error(
        `Could not queue the ${type} sync of page ${pageId}: ${message}`,
      );
      await this.deps.pageStore
        .addEvents({
          pageId,
          events: [
            {
              type: "sync_failed",
              detail: `The ${type} event could not be queued for the external incident systems: ${message}`,
            },
          ],
        })
        .catch(() => {});
    }
  }

  /**
   * Deliver the pending rows of a page and target, oldest first. Throws a
   * {@link SyncDeliveryError} when a delivery failed and should be retried by
   * the queue; returns normally when nothing (more) is deliverable.
   */
  async drain({
    pageId,
    targetId,
  }: {
    pageId: string;
    targetId: string;
  }): Promise<{ delivered: number; failed: number }> {
    const { store } = this.deps;
    let delivered = 0;
    let failed = 0;
    for (;;) {
      const next = await store.nextPending({ pageId, targetId });
      if (!next) return { delivered, failed };
      const now = this.now();
      if (next.leaseUntil && next.leaseUntil > now)
        return { delivered, failed };
      const row = await store.claim({
        id: next.id,
        now,
        leaseMs: SYNC_LEASE_MS,
      });
      // Somebody else holds it: they continue the drain.
      if (!row) return { delivered, failed };

      const target = await store.getTarget({ id: targetId });
      if (!target) return { delivered, failed };
      if (!target.enabled) {
        await store.markFinal({ id: row.id, status: "skipped", at: now });
        continue;
      }
      const outcome = await this.deliver({ row, target });
      if (outcome === "delivered") delivered += 1;
      else failed += 1;
    }
  }

  /** One claimed row. Returns the outcome, or throws to have the queue retry. */
  private async deliver({
    row,
    target,
  }: {
    row: SyncOutboxRow;
    target: SyncTargetRow;
  }): Promise<"delivered" | "given-up"> {
    const { store, providers, pageStore } = this.deps;
    const provider = providers.get(target.providerId);
    const label = provider
      ? resolveText(provider.definition.label)
      : target.providerId;
    try {
      if (!provider) {
        throw new Error(
          `The paging-sync provider "${target.providerId}" is not installed.`,
        );
      }
      const page = await pageStore.getPage({ id: row.pageId });
      if (!page) {
        await store.markFinal({
          id: row.id,
          status: "skipped",
          at: this.now(),
        });
        return "delivered";
      }
      const event = eventOf({ row });
      if (!event) {
        // An event type this release does not know (a newer pod wrote it).
        await store.markFinal({
          id: row.id,
          status: "skipped",
          at: this.now(),
        });
        return "delivered";
      }
      const link = await store.getLink({
        pageId: page.id,
        targetId: target.id,
      });
      // An old event raises nothing. One that ends or answers an incident that
      // exists there is always delivered.
      if (
        !link &&
        isStale({
          since: event.at,
          staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS,
          now: this.now(),
        })
      ) {
        await store.markFinal({ id: row.id, status: "skipped", at: this.now() });
        return "delivered";
      }
      const resolvedEvent = await this.withActor({ event, row });
      const result = await provider.syncPage({
        connectionId: target.connectionRef,
        page: await this.snapshotOf({ page }),
        event: resolvedEvent,
        link: link
          ? { externalId: link.externalId, url: link.externalUrl }
          : null,
        externalServiceId: target.externalServiceId,
        idempotencyKey: `page-sync:${row.id}`,
      });
      if (result) {
        await store.saveLink({
          pageId: page.id,
          target,
          externalId: result.externalId,
          externalUrl: result.url ?? null,
        });
        if (!link) {
          await pageStore.addEvents({
            pageId: page.id,
            events: [
              {
                type: "note",
                detail: `Also raised in ${label} (${target.name})`,
              },
            ],
          });
        }
      }
      await store.markDelivered({ id: row.id, at: this.now() });
      return "delivered";
    } catch (error) {
      const message = extractErrorMessage(error, "unknown error").slice(
        0,
        MAX_ERROR_CHARS,
      );
      const finalAttempt = row.attempts >= SYNC_MAX_ATTEMPTS;
      await pageStore
        .addEvents({
          pageId: row.pageId,
          events: [
            {
              type: "sync_failed",
              channel: label,
              detail: finalAttempt
                ? `${label} (${target.name}): giving up on the ${row.type} event after ${row.attempts} attempts: ${message}`
                : `${label} (${target.name}): the ${row.type} event failed (attempt ${row.attempts} of ${SYNC_MAX_ATTEMPTS}), retrying: ${message}`,
            },
          ],
        })
        .catch(() => {});
      if (finalAttempt) {
        this.deps.logger.error(
          `Page sync to ${target.providerId} gave up on ${row.type} of page ${row.pageId}: ${message}`,
        );
        await store.markFinal({
          id: row.id,
          status: "failed",
          error: message,
          at: this.now(),
        });
        return "given-up";
      }
      await store.markRetry({ id: row.id, error: message });
      throw new SyncDeliveryError(
        `Page sync to ${target.providerId} failed (attempt ${row.attempts}): ${message}`,
      );
    }
  }

  private async withActor({
    event,
    row,
  }: {
    event: PageSyncEvent;
    row: SyncOutboxRow;
  }): Promise<PageSyncEvent> {
    if (event.type !== "acknowledged") return event;
    const userId = SyncEventPayloadSchema.safeParse(row.payload).data?.userId;
    if (!userId) return event;
    const names = await this.deps.userNames({ ids: [userId] });
    return { ...event, by: { userId, name: names.get(userId) ?? null } };
  }

  private async snapshotOf({ page }: { page: PageRow }): Promise<PageSyncPage> {
    return {
      pageId: page.id,
      systemId: page.systemId,
      systemName: await this.deps.systemName({ systemId: page.systemId }),
      title: page.title,
      severity: page.severity,
      source: page.source,
      status: page.status,
      problemId: page.problemId,
      incidentId: page.incidentId,
      openedAt: page.openedAt,
      level: page.currentLevel,
      cycle: page.cycle,
      url: this.deps.pageUrl({ pageId: page.id }),
    };
  }

  /** The sweep: re-enqueue the drain of rows whose job was lost. */
  async sweep({ limit }: { limit: number }): Promise<number> {
    const now = this.now();
    const stalled = await this.deps.store.stalledPairs({
      olderThan: new Date(now.getTime() - SYNC_SWEEP_AFTER_MS),
      now,
      limit,
    });
    for (const pair of stalled) {
      await this.deps.schedule({
        pageId: pair.pageId,
        targetId: pair.targetId,
        rowId: `sweep-${Math.floor(now.getTime() / 60_000)}`,
        delaySeconds: 0,
      });
    }
    return stalled.length;
  }
}
