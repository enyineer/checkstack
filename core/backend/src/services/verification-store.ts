import { and, eq, lt, lte, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "../schema";
import {
  issueQuotaVerdict,
  type CountedWindow,
  type IssueQuotaResult,
  type VerificationStore,
} from "./verification-service";

const {
  verificationChallenges: challenges,
  verificationEvents: events,
  verificationRateLimits: rateLimits,
} = schema;

/** Postgres-backed verification store (core `public` schema). */
export function createDrizzleVerificationStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): VerificationStore {
  return {
    async upsertChallenge(challenge) {
      // One statement: the unique (purpose, subject, user) index makes a
      // re-issue replace the open challenge, new id and all.
      await db
        .insert(challenges)
        .values(challenge)
        .onConflictDoUpdate({
          target: [challenges.purpose, challenges.subject, challenges.userId],
          set: {
            id: challenge.id,
            codeHash: challenge.codeHash,
            context: challenge.context,
            attempts: 0,
            maxAttempts: challenge.maxAttempts,
            expiresAt: challenge.expiresAt,
            createdAt: sql`now()`,
          },
        });
    },

    async findChallenge({ id }) {
      const [row] = await db
        .select()
        .from(challenges)
        .where(eq(challenges.id, id))
        .limit(1);
      return row
        ? {
            id: row.id,
            purpose: row.purpose,
            subject: row.subject,
            userId: row.userId,
            codeHash: row.codeHash,
            context: row.context,
            attempts: row.attempts,
            maxAttempts: row.maxAttempts,
            expiresAt: row.expiresAt,
          }
        : undefined;
    },

    async spendAttempt({ id }) {
      const [row] = await db
        .update(challenges)
        .set({ attempts: sql`${challenges.attempts} + 1` })
        .where(
          and(
            eq(challenges.id, id),
            lt(challenges.attempts, challenges.maxAttempts),
          ),
        )
        .returning({ attempts: challenges.attempts });
      return row?.attempts;
    },

    async consumeChallenge({ id }) {
      const deleted = await db
        .delete(challenges)
        .where(eq(challenges.id, id))
        .returning({ id: challenges.id });
      return deleted.length > 0;
    },

    async deleteExpiredChallenges({ now }) {
      const deleted = await db
        .delete(challenges)
        .where(lte(challenges.expiresAt, now))
        .returning({ id: challenges.id });
      return deleted.length;
    },

    async appendEvent(event) {
      await db.insert(events).values({
        challengeId: event.challengeId,
        purpose: event.purpose,
        subject: event.subject,
        userId: event.userId,
        event: event.event,
        createdAt: event.at,
      });
    },

    async deleteEventsBefore({ cutoff }) {
      const deleted = await db
        .delete(events)
        .where(lt(events.createdAt, cutoff))
        .returning({ id: events.id });
      return deleted.length;
    },

    async takeIssueQuota({ limits, now, windowMs }) {
      // Lock the counter rows in one fixed (sorted) order so two issues that
      // share keys can never deadlock.
      const sorted = limits.toSorted((a, b) => a.key.localeCompare(b.key));
      const nowAt = sql`${now.toISOString()}::timestamptz`;
      const restartBefore = sql`${new Date(now.getTime() - windowMs).toISOString()}::timestamptz`;
      const refused = new QuotaRefused();
      try {
        return await db.transaction(async (tx) => {
          const counted: CountedWindow[] = [];
          for (const limit of sorted) {
            // Atomic per key: the upsert takes the row lock, so a concurrent
            // issue on any pod waits here and then counts on top of ours. A
            // window that is over restarts at `now`.
            const [row] = await tx
              .insert(rateLimits)
              .values({ key: limit.key, count: 1, windowStart: now })
              .onConflictDoUpdate({
                target: rateLimits.key,
                set: {
                  count: sql`CASE WHEN ${rateLimits.windowStart} <= ${restartBefore} THEN 1 ELSE ${rateLimits.count} + 1 END`,
                  windowStart: sql`CASE WHEN ${rateLimits.windowStart} <= ${restartBefore} THEN ${nowAt} ELSE ${rateLimits.windowStart} END`,
                },
              })
              .returning({
                count: rateLimits.count,
                windowStart: rateLimits.windowStart,
              });
            counted.push({ limit, count: row!.count, windowStart: row!.windowStart });
          }
          const verdict = issueQuotaVerdict({ counted, now, windowMs });
          if (!verdict.allowed) {
            // Roll back EVERY counter: a refused issue counts against nothing.
            refused.verdict = verdict;
            throw refused;
          }
          return verdict;
        });
      } catch (error) {
        if (error === refused && refused.verdict) return refused.verdict;
        throw error;
      }
    },

    async deleteRateWindowsBefore({ before }) {
      const deleted = await db
        .delete(rateLimits)
        .where(lt(rateLimits.windowStart, before))
        .returning({ key: rateLimits.key });
      return deleted.length;
    },
  };
}

/** Thrown inside the quota transaction to roll back a refused issue. */
class QuotaRefused extends Error {
  verdict: IssueQuotaResult | undefined;
  constructor() {
    super("verification issue quota exhausted");
  }
}
