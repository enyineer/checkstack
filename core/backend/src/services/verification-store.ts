import { and, eq, lt, lte, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "../schema";
import type { VerificationStore } from "./verification-service";

const { verificationChallenges: challenges, verificationEvents: events } =
  schema;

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
  };
}
