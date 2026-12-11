import { lt } from "drizzle-orm";
import type { Logger, SafeDatabase } from "@checkstack/backend-api";
import { extractErrorMessage } from "@checkstack/common";
import * as schema from "./schema";
import {
  affectedResourceIds,
  type NotificationAffected,
  type NotificationAudienceEvent,
  type NotificationAudienceSink,
} from "./audience";

/** Claims of external-audience fan-outs, one per idempotency key (Postgres). */
export interface AudienceDispatchClaims {
  /** `true` for the first claim of `idempotencyKey` on any pod, `false` after. */
  claim(args: { idempotencyKey: string }): Promise<boolean>;
  /** Forget claims older than `before` (bounded table growth). */
  prune(args: { before: Date }): Promise<void>;
}

export function createAudienceDispatchClaims({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): AudienceDispatchClaims {
  return {
    async claim({ idempotencyKey }) {
      const inserted = await db
        .insert(schema.notificationAudienceDispatches)
        .values({ idempotencyKey })
        .onConflictDoNothing()
        .returning({ key: schema.notificationAudienceDispatches.idempotencyKey });
      return inserted.length > 0;
    },
    async prune({ before }) {
      await db
        .delete(schema.notificationAudienceDispatches)
        .where(lt(schema.notificationAudienceDispatches.createdAt, before));
    },
  };
}

/**
 * Hand one notification to every external-audience sink, at most once per
 * idempotency key: a retried `notifyFollowers` (same key) must not email a
 * status page's subscribers twice. The key is claimed in Postgres BEFORE any
 * sink runs, so the decision is the same on every pod. Without a key every
 * call delivers (nothing identifies a retry). Sink failures are contained.
 */
export async function deliverToAudienceSinksOnce({
  sinks,
  event,
  affected,
  idempotencyKey,
  claims,
  logger,
}: {
  sinks: readonly NotificationAudienceSink[];
  /** The event without `resourceIds`; each sink gets the ids of its own type. */
  event: Omit<NotificationAudienceEvent, "resourceIds">;
  affected: NotificationAffected;
  idempotencyKey: string | undefined;
  claims: Pick<AudienceDispatchClaims, "claim">;
  logger: Logger;
}): Promise<{ delivered: boolean }> {
  if (sinks.length === 0) return { delivered: false };
  if (idempotencyKey !== undefined) {
    let fresh: boolean;
    try {
      fresh = await claims.claim({ idempotencyKey });
    } catch (error) {
      // Without the claim a retry could double-send: skip rather than risk it.
      logger.error(
        `[audience] could not claim ${idempotencyKey}, skipping the sinks: ${extractErrorMessage(error)}`,
      );
      return { delivered: false };
    }
    if (!fresh) return { delivered: false };
  }
  await Promise.all(
    sinks.map(async (sink) => {
      try {
        await sink.deliver({
          ...event,
          resourceIds: affectedResourceIds({ resourceType: sink.resourceType, affected }),
        });
      } catch (error) {
        logger.error("[audience] sink delivery failed:", error);
      }
    }),
  );
  return { delivered: true };
}
