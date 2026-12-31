import { and, eq, lt } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { extractErrorMessage } from "@checkstack/common";
import * as schema from "./schema";
import {
  affectedResourceIds,
  type NotificationAffected,
  type NotificationAudienceEvent,
  type NotificationAudienceSink,
} from "@checkstack/notification-backend-api";

/**
 * Claims of external-audience fan-outs, one per (sink, idempotency key) in
 * Postgres so the decision is the same on every pod. A sink is identified by
 * its qualified id (the `resource_type` column predates sink ids and now holds
 * them; claims are short-lived dedupe rows, pruned after the retry window).
 */
export interface AudienceDispatchClaims {
  /** `true` for the first claim of (sink, key) on any pod, `false` after. */
  claim(args: { sinkId: string; idempotencyKey: string }): Promise<boolean>;
  /** Drop the claim of a FAILED send so a later retry attempts it again. */
  release(args: { sinkId: string; idempotencyKey: string }): Promise<void>;
  /** Forget claims older than `before` (bounded table growth). */
  prune(args: { before: Date }): Promise<void>;
}

export function createAudienceDispatchClaims({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): AudienceDispatchClaims {
  return {
    async claim({ sinkId, idempotencyKey }) {
      const inserted = await db
        .insert(schema.notificationAudienceDispatches)
        .values({ resourceType: sinkId, idempotencyKey })
        .onConflictDoNothing()
        .returning({ key: schema.notificationAudienceDispatches.idempotencyKey });
      return inserted.length > 0;
    },
    async release({ sinkId, idempotencyKey }) {
      await db
        .delete(schema.notificationAudienceDispatches)
        .where(
          and(
            eq(schema.notificationAudienceDispatches.resourceType, sinkId),
            eq(schema.notificationAudienceDispatches.idempotencyKey, idempotencyKey),
          ),
        );
    },
    async prune({ before }) {
      await db
        .delete(schema.notificationAudienceDispatches)
        .where(lt(schema.notificationAudienceDispatches.createdAt, before));
    },
  };
}

/** The outcome of one external-audience fan-out. */
export interface AudienceDispatchResult {
  /** `true` when at least one sink was attempted (claimed, or key-less). */
  delivered: boolean;
  /**
   * The qualified ids of the sinks whose send threw. Their claims were
   * released, so a caller that retries with the same key attempts them again
   * while the sinks that succeeded stay claimed.
   */
  failed: string[];
}

/**
 * Hand one notification to every external-audience sink, at most once per
 * (sink, idempotency key): a retried `notifyFollowers` (same key) must not
 * email a status page's subscribers twice. Each sink claims its (resource type,
 * key) in Postgres BEFORE it runs, so the decision is the same on every pod.
 * A send that fails releases its claim and is REPORTED in `failed`, so the
 * caller can retry (a later `notifyFollowers` with the same key attempts the
 * failed sink again instead of losing it). Without a key every call delivers
 * (nothing identifies a retry). A sink failure never stops the other sinks.
 *
 * An external audience never hears about something a team keeps private: when
 * the notification is about a private object, no sink gets it, and when that
 * cannot be found out, the sinks count as failed. The objects of a sink's own
 * type are left to the sink, whose owner chose to publish them.
 */
export async function deliverToAudienceSinksOnce({
  sinks,
  event,
  affected,
  listPrivateObjectIds,
  idempotencyKey,
  claims,
  logger,
}: {
  sinks: readonly NotificationAudienceSink[];
  /** The event without `resourceIds`; each sink gets the ids of its own type. */
  event: Omit<NotificationAudienceEvent, "resourceIds" | "deliveryKey">;
  affected: NotificationAffected;
  /** The private objects of a type (auth). Throws when auth cannot answer. */
  listPrivateObjectIds: (args: { objectType: string }) => Promise<string[]>;
  idempotencyKey: string | undefined;
  claims: Pick<AudienceDispatchClaims, "claim" | "release">;
  logger: Logger;
}): Promise<AudienceDispatchResult> {
  if (sinks.length === 0) return { delivered: false, failed: [] };
  let delivered = false;
  const failed: string[] = [];
  const deliveryKey = idempotencyKey ?? crypto.randomUUID();
  await Promise.all(
    sinks.map(async (sink) => {
      try {
        const isPrivate = await isAboutPrivateObject({
          about: affected.about.filter(
            (ref) => ref.targetTypeId !== sink.resourceType,
          ),
          listPrivateObjectIds,
        });
        if (isPrivate) return;
      } catch (error) {
        failed.push(sink.id);
        logger.error(
          `[audience] could not check what is private, ${sink.id} got nothing: ${extractErrorMessage(error)}`,
        );
        return;
      }
      if (idempotencyKey !== undefined) {
        let fresh: boolean;
        try {
          fresh = await claims.claim({ sinkId: sink.id, idempotencyKey });
        } catch (error) {
          // Without the claim a retry could double-send: skip rather than risk it.
          logger.error(
            `[audience] could not claim ${sink.id}:${idempotencyKey}, skipping the sink: ${extractErrorMessage(error)}`,
          );
          return;
        }
        if (!fresh) return;
      }
      delivered = true;
      try {
        await sink.deliver({
          event: {
            ...event,
            deliveryKey,
            resourceIds: affectedResourceIds({
              resourceType: sink.resourceType,
              affected,
            }),
            resourceStatuses: Object.fromEntries(
              (affected.subjects ?? []).flatMap((subject) =>
                subject.kind === sink.resourceType && subject.status
                  ? [[subject.id, subject.status]]
                  : [],
              ),
            ),
          },
        });
      } catch (error) {
        failed.push(sink.id);
        logger.error(`[audience] sink ${sink.id} delivery failed:`, error);
        if (idempotencyKey !== undefined) {
          // A failed send is not done: release so a retry attempts it again.
          try {
            await claims.release({ sinkId: sink.id, idempotencyKey });
          } catch (releaseError) {
            logger.error(
              `[audience] could not release ${sink.id}:${idempotencyKey} after a failed send: ${extractErrorMessage(releaseError)}`,
            );
          }
        }
      }
    }),
  );
  return { delivered, failed };
}

async function isAboutPrivateObject({
  about,
  listPrivateObjectIds,
}: {
  about: NotificationAffected["about"];
  listPrivateObjectIds: (args: { objectType: string }) => Promise<string[]>;
}): Promise<boolean> {
  const types = [...new Set(about.map((ref) => ref.targetTypeId))];
  const lists = await Promise.all(
    types.map(async (objectType) => {
      const privateIds = new Set(await listPrivateObjectIds({ objectType }));
      return about.some(
        (ref) => ref.targetTypeId === objectType && privateIds.has(ref.resourceKey),
      );
    }),
  );
  return lists.includes(true);
}

/**
 * An external-audience fan-out left one or more sinks undelivered. Thrown by
 * `notifyFollowers` AFTER the auth-user fan-out, so an outbox/queue retry with
 * the same idempotency key re-runs the fan-out: the failed sinks are attempted
 * again (their claim was released) while the sinks that already succeeded stay
 * claimed and are not emailed twice.
 */
export class AudienceSinkDeliveryError extends Error {
  /** The qualified ids of the sinks that failed, sorted. */
  readonly failedSinkIds: string[];
  constructor({
    failedSinkIds,
    idempotencyKey,
  }: {
    failedSinkIds: string[];
    idempotencyKey: string;
  }) {
    const sorted = failedSinkIds.toSorted();
    super(
      `audience sink delivery failed for ${sorted.join(", ")} (idempotency key ${idempotencyKey}); retry to reach the remaining sinks`,
    );
    this.name = "AudienceSinkDeliveryError";
    this.failedSinkIds = sorted;
  }
}
