import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { NotificationDetailsSchema } from "@checkstack/notification-common";
import { z } from "zod";
import { HeldNotificationPayloadSchema } from "./held-payload";
import * as schema from "./schema";

/**
 * How long a pod may work on a claimed row before another one takes it over.
 * Longer than the longest single send (75 seconds), and renewed before each
 * recipient.
 */
export const FAN_OUT_LEASE_MS = 3 * 60_000;

const shared = {
  /** The message, with absolute links. */
  message: HeldNotificationPayloadSchema,
  /** Times, written into the body in each recipient's time zone. */
  details: NotificationDetailsSchema.optional(),
  thread: z
    .object({ key: z.string(), event: z.enum(["start", "update", "resolve"]) })
    .optional(),
  acknowledge: z
    .object({ actionId: z.string(), params: z.record(z.string(), z.unknown()) })
    .optional(),
};

/** What it takes to send one notification to one person's channels. */
export const UserFanOutSchema = z.object(shared);
export type UserFanOut = z.infer<typeof UserFanOutSchema>;

const ResourceRefSchema = z.object({
  targetTypeId: z.string(),
  resourceKey: z.string(),
});

/** What it takes to send one alert to the channels of the teams that follow it. */
export const TeamFanOutSchema = z.object({
  ...shared,
  alertTypeId: z.string(),
  readRuleIds: z.array(z.string()),
  about: z.array(
    ResourceRefSchema.extend({ parents: z.array(ResourceRefSchema).optional() }),
  ),
  environmentId: z.string().nullable(),
  idempotencyKey: z.string().optional(),
});
export type TeamFanOut = z.infer<typeof TeamFanOutSchema>;

/** The claim of one pod on some rows. */
export interface FanOutClaim {
  /** Unique per claim. */
  token: string;
  now: Date;
}

export interface UserFanOutRow {
  id: string;
  notificationId: string;
  userId: string;
  attempts: number;
  createdAt: Date;
}

export type ClaimedFanOut = {
  id: string;
  attempts: number;
  createdAt: Date;
  payload: unknown;
} & (
  | { kind: "user"; notificationId: string; userId: string }
  | { kind: "team" }
);

/**
 * The outbox of sends outside the app, in Postgres so any pod can finish what
 * another one started.
 */
export interface FanOutStore {
  /**
   * Store the notifications and, in the same transaction, their outstanding
   * sends, claimed by the caller. A person who already has a notification with
   * the same idempotency key gets no second one and is not returned.
   */
  insertNotifications(args: {
    notifications: Array<typeof schema.notifications.$inferInsert>;
    payload: UserFanOut;
    claim: FanOutClaim;
  }): Promise<UserFanOutRow[]>;
  /** Store the outstanding team channel sends of one alert, claimed. */
  insertTeam(args: { payload: TeamFanOut; claim: FanOutClaim }): Promise<{ id: string }>;
  /** The stored notifications of a key, and whether a send is outstanding. */
  existing(args: {
    idempotencyKey: string;
    userIds: string[];
  }): Promise<Array<{ notificationId: string; userId: string; outstanding: boolean }>>;
  /** Claim the outstanding sends of these notifications that nobody works on. */
  claimFor(args: {
    notificationIds: string[];
    claim: FanOutClaim;
  }): Promise<UserFanOutRow[]>;
  /** Claim whatever is due, oldest first. */
  claimDue(args: { claim: FanOutClaim; limit: number }): Promise<ClaimedFanOut[]>;
  /** Keep the claim; `false` when another pod took the row over. */
  renew(args: { id: string; claim: FanOutClaim }): Promise<boolean>;
  /** Everything was tried: forget the rows. */
  finish(args: { ids: string[]; token: string }): Promise<void>;
  /** Give the claim back, to try again at `retryAt`. */
  release(args: { ids: string[]; token: string; retryAt: Date }): Promise<void>;
  /** Channels that were already tried, or hold the message for a digest. */
  settledChannels(args: { notificationId: string }): Promise<Set<string>>;
}

const leaseEnd = ({ now }: FanOutClaim): Date =>
  new Date(now.getTime() + FAN_OUT_LEASE_MS);

export function createFanOutStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): FanOutStore {
  const t = schema.notificationFanOuts;
  const n = schema.notifications;

  const claimed = (claim: FanOutClaim) => ({
    claimToken: claim.token,
    nextAttemptAt: leaseEnd(claim),
    attempts: sql`${t.attempts} + 1`,
  });

  return {
    async insertNotifications({ notifications, payload, claim }) {
      return db.transaction(async (tx) => {
        const inserted = await tx
          .insert(n)
          .values(notifications)
          .onConflictDoNothing()
          .returning({ id: n.id, userId: n.userId });
        if (inserted.length === 0) return [];
        const rows = inserted.map(
          (row): UserFanOutRow => ({
            id: randomUUID(),
            notificationId: row.id,
            userId: row.userId,
            attempts: 1,
            createdAt: claim.now,
          }),
        );
        await tx.insert(t).values(
          rows.map((row) => ({
            ...row,
            kind: "user" as const,
            payload,
            claimToken: claim.token,
            nextAttemptAt: leaseEnd(claim),
          })),
        );
        return rows;
      });
    },

    async insertTeam({ payload, claim }) {
      const id = randomUUID();
      await db.insert(t).values({
        id,
        kind: "team",
        payload,
        claimToken: claim.token,
        nextAttemptAt: leaseEnd(claim),
        createdAt: claim.now,
      });
      return { id };
    },

    async existing({ idempotencyKey, userIds }) {
      if (userIds.length === 0) return [];
      return db
        .select({
          notificationId: n.id,
          userId: n.userId,
          outstanding: sql<boolean>`${t.id} is not null`,
        })
        .from(n)
        .leftJoin(t, eq(t.notificationId, n.id))
        .where(and(eq(n.idempotencyKey, idempotencyKey), inArray(n.userId, userIds)));
    },

    async claimFor({ notificationIds, claim }) {
      if (notificationIds.length === 0) return [];
      const rows = await db
        .update(t)
        .set(claimed(claim))
        .where(
          and(
            inArray(t.notificationId, notificationIds),
            lte(t.nextAttemptAt, claim.now),
          ),
        )
        .returning();
      return rows.flatMap((row) =>
        row.notificationId && row.userId
          ? [{ ...row, notificationId: row.notificationId, userId: row.userId }]
          : [],
      );
    },

    async claimDue({ claim, limit }) {
      const due = db
        .select({ id: t.id })
        .from(t)
        .where(lte(t.nextAttemptAt, claim.now))
        .orderBy(t.nextAttemptAt)
        .limit(limit)
        .for("update", { skipLocked: true });
      const rows = await db
        .update(t)
        .set(claimed(claim))
        .where(inArray(t.id, due))
        .returning();
      return rows.flatMap((row): ClaimedFanOut[] => {
        const base = {
          id: row.id,
          attempts: row.attempts,
          createdAt: row.createdAt,
          payload: row.payload,
        };
        if (row.kind === "team") return [{ ...base, kind: "team" }];
        return row.notificationId && row.userId
          ? [
              {
                ...base,
                kind: "user",
                notificationId: row.notificationId,
                userId: row.userId,
              },
            ]
          : [];
      });
    },

    async renew({ id, claim }) {
      const kept = await db
        .update(t)
        .set({ nextAttemptAt: leaseEnd(claim) })
        .where(and(eq(t.id, id), eq(t.claimToken, claim.token)))
        .returning({ id: t.id });
      return kept.length > 0;
    },

    async finish({ ids, token }) {
      if (ids.length === 0) return;
      await db.delete(t).where(and(inArray(t.id, ids), eq(t.claimToken, token)));
    },

    async release({ ids, token, retryAt }) {
      if (ids.length === 0) return;
      await db
        .update(t)
        .set({ claimToken: null, nextAttemptAt: retryAt })
        .where(and(inArray(t.id, ids), eq(t.claimToken, token)));
    },

    async settledChannels({ notificationId }) {
      const attempts = schema.notificationDeliveryAttempts;
      const held = schema.notificationDigestItems;
      const [tried, waiting] = await Promise.all([
        db
          .selectDistinct({ id: attempts.strategyQualifiedId })
          .from(attempts)
          .where(eq(attempts.notificationId, notificationId)),
        db
          .select({ id: held.strategyQualifiedId })
          .from(held)
          .where(
            and(isNotNull(held.notificationId), eq(held.notificationId, notificationId)),
          ),
      ]);
      return new Set([...tried, ...waiting].map((row) => row.id));
    },
  };
}
