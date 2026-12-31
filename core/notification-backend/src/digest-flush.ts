import { isStale } from "@checkstack/backend-api";
import { extractErrorMessage, type Logger } from "@checkstack/common";
import { mapWithConcurrency } from "./concurrency";
import type { DigestDeliveryOutcome } from "./external-delivery";
import type { DigestStore, HeldItem } from "./delivery-stores";
import { teamChannelIdOfRecipient } from "./team-channels";

/** Most held items one flush tick claims. */
export const DIGEST_CLAIM_LIMIT = 500;
/** A claim older than this is reclaimable: its pod died mid-delivery. */
export const DIGEST_CLAIM_LEASE_MS = 5 * 60_000;
/** Digests sent at the same time by one tick. */
const DIGEST_CONCURRENCY = 5;
/** Failed deliveries are retried this many times in all, then given up on. */
export const DIGEST_MAX_ATTEMPTS = 3;

/** A held message this much later than it was to be released is not sent anymore. */
export const DIGEST_STALE_AFTER_SECONDS = 24 * 60 * 60;

export interface DigestFlushResult {
  claimed: number;
  digestsDelivered: number;
  digestsDropped: number;
  digestsFailed: number;
  itemsGivenUp: number;
}

/** Exponential retry delay: 5 min, 10 min, 20 min... */
export function digestRetryDelayMs({ attempts }: { attempts: number }): number {
  return 5 * 60_000 * 2 ** attempts;
}

function groupKey(item: HeldItem): string {
  return `${item.userId}\u0000${item.strategyQualifiedId}`;
}

/**
 * One flush tick: claim the due items, deliver ONE digest per (user, channel),
 * then settle the claim.
 *
 * Exactly-once across pods: `claimDue` hands every row to at most one caller
 * (row locks with SKIP LOCKED). A tick with many digests can outlive the lease,
 * so the claim of a digest is renewed right before it is sent and only what is
 * still held goes out; one send is far shorter than the lease. `finish` /
 * `releaseForRetry` only act on rows still carrying THIS tick's claim token, so
 * a pod that stalled past the lease cannot settle them. The one window
 * that cannot be closed without two-phase commit with the chat platform is a
 * crash between "chat platform accepted the message" and `finish`; the lease
 * then makes the items due again (at-least-once in that crash case only).
 */
export async function flushDueDigests({
  store,
  deliver,
  logger,
  now,
  claimToken,
  limit = DIGEST_CLAIM_LIMIT,
  leaseMs = DIGEST_CLAIM_LEASE_MS,
  maxAttempts = DIGEST_MAX_ATTEMPTS,
}: {
  store: DigestStore;
  deliver: (args: {
    userId: string;
    strategyQualifiedId: string;
    items: HeldItem[];
  }) => Promise<DigestDeliveryOutcome>;
  logger: Logger;
  /** The clock; read again before each digest. */
  now: () => Date;
  /** Unique per tick and pod. */
  claimToken: string;
  limit?: number;
  leaseMs?: number;
  maxAttempts?: number;
}): Promise<DigestFlushResult> {
  const result: DigestFlushResult = {
    claimed: 0,
    digestsDelivered: 0,
    digestsDropped: 0,
    digestsFailed: 0,
    itemsGivenUp: 0,
  };
  const startedAt = now();
  const claimed = await store.claimDue({ now: startedAt, claimToken, limit, leaseMs });
  result.claimed = claimed.length;
  if (claimed.length === 0) return result;

  // No instance ran when these were due. Yesterday's news stays in the inbox.
  const late = claimed.filter((item) =>
    isStale({
      since: item.releaseAt,
      staleAfterSeconds: DIGEST_STALE_AFTER_SECONDS,
      now: startedAt,
    }),
  );
  if (late.length > 0) {
    logger.warn(
      `[digest] Did not send ${late.length} held item(s) that should have gone out more than a day ago.`,
    );
    await store.finish({ ids: late.map((item) => item.id), claimToken, now: startedAt });
  }

  const groups = new Map<string, HeldItem[]>();
  for (const item of claimed) {
    if (late.includes(item)) continue;
    const list = groups.get(groupKey(item)) ?? [];
    list.push(item);
    groups.set(groupKey(item), list);
  }

  const flushGroup = async (group: HeldItem[]): Promise<void> => {
    const held = await store.renew({
      ids: group.map((item) => item.id),
      claimToken,
      now: now(),
    });
    const items = group.filter((item) => held.has(item.id));
    const [first] = items;
    if (!first) return;
    const ids = items.map((i) => i.id);
    let outcome: DigestDeliveryOutcome;
    try {
      outcome = await deliver({
        userId: first.userId,
        strategyQualifiedId: first.strategyQualifiedId,
        items,
      });
    } catch (error) {
      outcome = { outcome: "failed", error: extractErrorMessage(error) };
    }

    if (outcome.outcome === "delivered") {
      result.digestsDelivered += 1;
      await store.finish({ ids, claimToken, now: now() });
    } else if (outcome.outcome === "dropped") {
      result.digestsDropped += 1;
      logger.debug(
        `[digest] Dropped ${items.length} held item(s) of ${first.userId} on ${first.strategyQualifiedId}: ${outcome.reason}`,
      );
      await store.finish({ ids, claimToken, now: now() });
    } else {
      result.digestsFailed += 1;
      // Retry items that still have attempts left; give up on the rest, and on
      // all of them when the channel said a retry cannot help.
      const retryable = (outcome.failure ?? "retryable") === "retryable";
      const retry = items.filter((i) => retryable && i.attempts + 1 < maxAttempts);
      const giveUp = items.filter((i) => !retry.includes(i));
      const maxSoFar = Math.max(...items.map((i) => i.attempts));
      await store.releaseForRetry({
        ids: retry.map((i) => i.id),
        claimToken,
        retryAt: new Date(
          now().getTime() +
            Math.max(
              digestRetryDelayMs({ attempts: maxSoFar }),
              outcome.retryAfterMs ?? 0,
            ),
        ),
      });
      if (giveUp.length > 0) {
        result.itemsGivenUp += giveUp.length;
        logger.warn(
          `[digest] Giving up on ${giveUp.length} held item(s) of ${first.userId} on ${first.strategyQualifiedId} after ${retryable ? `${maxAttempts} attempts` : `a ${outcome.failure} failure`}: ${outcome.error}`,
        );
        await store.finish({
          ids: giveUp.map((i) => i.id),
          claimToken,
          now: now(),
        });
      }
    }
  };
  await mapWithConcurrency({
    items: [...groups.values()],
    limit: DIGEST_CONCURRENCY,
    fn: async (group) => {
      try {
        await flushGroup(group);
      } catch (error) {
        // One digest never stops the others; its claim runs out by itself.
        logger.error(`[digest] Could not settle a digest: ${extractErrorMessage(error)}`);
      }
    },
  });
  return result;
}

type DigestDeliver = (args: {
  userId: string;
  strategyQualifiedId: string;
  items: HeldItem[];
}) => Promise<DigestDeliveryOutcome>;

/**
 * One deliver callback for both kinds of held item: a person's (the user id)
 * and a team channel's (`team-channel:<id>`). Both share the claim, lease and
 * retry machinery of {@link flushDueDigests}.
 */
export function routeDigestDelivery({
  person,
  teamChannel,
}: {
  person: DigestDeliver;
  teamChannel: (args: { channelId: string; items: HeldItem[] }) => Promise<DigestDeliveryOutcome>;
}): DigestDeliver {
  return async (args) => {
    const channelId = teamChannelIdOfRecipient(args.userId);
    return channelId === undefined
      ? person(args)
      : teamChannel({ channelId, items: args.items });
  };
}

/** Finished digest items are kept this long (debugging), then deleted. */
export const FINISHED_DIGEST_RETENTION_MS = 3 * 24 * 3_600_000;
/** A thread root idle this long is forgotten; a later update starts a new thread. */
export const IDLE_THREAD_RETENTION_MS = 30 * 24 * 3_600_000;

/**
 * Bound the growth of delivery state: finished digest items, expired button
 * handles / link requests / replay keys, and idle thread roots. Idempotent and
 * safe to run on every pod; deletes are by predicate.
 */
export async function pruneDeliveryState({
  digests,
  interactions,
  threads,
  now,
}: {
  digests: Pick<DigestStore, "pruneFinished">;
  interactions: { pruneExpired(args: { now: Date }): Promise<void> };
  threads: { prune(args: { before: Date }): Promise<number> };
  now: Date;
}): Promise<void> {
  await Promise.all([
    digests.pruneFinished({
      before: new Date(now.getTime() - FINISHED_DIGEST_RETENTION_MS),
    }),
    interactions.pruneExpired({ now }),
    threads.prune({
      before: new Date(now.getTime() - IDLE_THREAD_RETENTION_MS),
    }),
  ]);
}
