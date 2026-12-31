import { and, eq, gt, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  ChannelFilterSchema,
  type ChannelFilter,
  type FollowImportance,
} from "@checkstack/notification-common";
import * as schema from "./schema";
import {
  DEFAULT_CHANNEL_PREFS,
  DEFAULT_QUIET_HOURS,
  type ChannelDeliveryPrefs,
  type DeliveryMode,
  type HeldBy,
  type QuietHoursSettings,
} from "./delivery-schedule";

type Db = SafeDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Delivery schedule (quiet hours + per-channel mode)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface UserSchedule {
  quiet: QuietHoursSettings;
  /** Only channels the user changed; every other channel is `instant`. */
  channels: Map<string, ChannelDeliveryPrefs>;
  /** Only channels the user chose a filter for; the others use their default. */
  filters: Map<string, ChannelFilter>;
}

export interface ScheduleStore {
  /** One query pair for a whole fan-out (no per-recipient round trips). */
  loadForUsers(args: { userIds: string[] }): Promise<Map<string, UserSchedule>>;
  setQuietHours(args: {
    userId: string;
    quiet: QuietHoursSettings;
  }): Promise<void>;
  /**
   * The time zone the person saved with their delivery schedule; undefined
   * when they never saved one (the default "UTC" says nothing about them).
   */
  savedTimeZone(args: { userId: string }): Promise<string | undefined>;
  setChannel(args: {
    userId: string;
    strategyQualifiedId: string;
    prefs: ChannelDeliveryPrefs;
  }): Promise<void>;
  /** Store what a channel receives; `null` goes back to the channel's default. */
  setFilter(args: {
    userId: string;
    strategyQualifiedId: string;
    filter: ChannelFilter | null;
  }): Promise<void>;
  /**
   * The highest importance of the person's earlier notifications about the same
   * thing (the same collapse key) as this one; undefined when there is none.
   */
  peakImportance(args: {
    notificationId: string;
  }): Promise<FollowImportance | undefined>;
}

function toQuiet(
  row: typeof schema.notificationUserDeliverySettings.$inferSelect,
): QuietHoursSettings {
  return {
    timeZone: row.timeZone,
    quietHoursEnabled: row.quietHoursEnabled,
    quietStart: row.quietStart,
    quietEnd: row.quietEnd,
    criticalBypass: row.criticalBypass,
  };
}

export function createScheduleStore({ db }: { db: Db }): ScheduleStore {
  return {
    async loadForUsers({ userIds }) {
      const result = new Map<string, UserSchedule>();
      for (const userId of userIds) {
        result.set(userId, {
          quiet: DEFAULT_QUIET_HOURS,
          channels: new Map(),
          filters: new Map(),
        });
      }
      if (userIds.length === 0) return result;
      const [settings, channels] = await Promise.all([
        db
          .select()
          .from(schema.notificationUserDeliverySettings)
          .where(
            inArray(schema.notificationUserDeliverySettings.userId, userIds),
          ),
        db
          .select()
          .from(schema.notificationChannelDeliveryPrefs)
          .where(
            inArray(schema.notificationChannelDeliveryPrefs.userId, userIds),
          ),
      ]);
      for (const row of settings) {
        const entry = result.get(row.userId);
        if (entry) entry.quiet = toQuiet(row);
      }
      for (const row of channels) {
        result.get(row.userId)?.channels.set(row.strategyQualifiedId, {
          mode: row.mode as DeliveryMode,
          dailyAt: row.dailyAt,
          respectQuietHours: row.respectQuietHours,
        });
        // An unreadable value counts as no choice.
        const filter = ChannelFilterSchema.safeParse(row.filter);
        if (filter.success) {
          result.get(row.userId)?.filters.set(row.strategyQualifiedId, filter.data);
        }
      }
      return result;
    },

    async savedTimeZone({ userId }) {
      const [row] = await db
        .select({ timeZone: schema.notificationUserDeliverySettings.timeZone })
        .from(schema.notificationUserDeliverySettings)
        .where(eq(schema.notificationUserDeliverySettings.userId, userId));
      return row?.timeZone;
    },

    async setQuietHours({ userId, quiet }) {
      const values = {
        userId,
        timeZone: quiet.timeZone,
        quietHoursEnabled: quiet.quietHoursEnabled,
        quietStart: quiet.quietStart,
        quietEnd: quiet.quietEnd,
        criticalBypass: quiet.criticalBypass,
        updatedAt: new Date(),
      };
      await db
        .insert(schema.notificationUserDeliverySettings)
        .values(values)
        .onConflictDoUpdate({
          target: schema.notificationUserDeliverySettings.userId,
          set: values,
        });
    },

    async setChannel({ userId, strategyQualifiedId, prefs }) {
      const values = {
        userId,
        strategyQualifiedId,
        mode: prefs.mode,
        dailyAt: prefs.dailyAt,
        respectQuietHours: prefs.respectQuietHours,
        updatedAt: new Date(),
      };
      await db
        .insert(schema.notificationChannelDeliveryPrefs)
        .values(values)
        .onConflictDoUpdate({
          target: [
            schema.notificationChannelDeliveryPrefs.userId,
            schema.notificationChannelDeliveryPrefs.strategyQualifiedId,
          ],
          set: values,
        });
    },

    async setFilter({ userId, strategyQualifiedId, filter }) {
      const table = schema.notificationChannelDeliveryPrefs;
      // Only the filter: the delivery mode of an existing row stays.
      await db
        .insert(table)
        .values({ userId, strategyQualifiedId, filter })
        .onConflictDoUpdate({
          target: [table.userId, table.strategyQualifiedId],
          set: { filter, updatedAt: new Date() },
        });
    },

    async peakImportance({ notificationId }) {
      const table = schema.notifications;
      const earlier = alias(table, "earlier");
      const rows = await db
        .selectDistinct({ importance: earlier.importance })
        .from(table)
        .innerJoin(
          earlier,
          and(
            eq(earlier.userId, table.userId),
            eq(earlier.collapseKey, table.collapseKey),
            lt(earlier.createdAt, table.createdAt),
          ),
        )
        .where(eq(table.id, notificationId));
      const found = new Set(rows.map((row) => row.importance));
      if (found.has("critical")) return "critical";
      if (found.has("warning")) return "warning";
      return found.has("info") ? "info" : undefined;
    },
  };
}

export function scheduleForUser({
  schedules,
  userId,
}: {
  schedules: Map<string, UserSchedule>;
  userId: string;
}): UserSchedule {
  return (
    schedules.get(userId) ?? {
      quiet: DEFAULT_QUIET_HOURS,
      channels: new Map(),
      filters: new Map(),
    }
  );
}

export function channelPrefsFor({
  schedule,
  strategyQualifiedId,
}: {
  schedule: UserSchedule;
  strategyQualifiedId: string;
}): ChannelDeliveryPrefs {
  return schedule.channels.get(strategyQualifiedId) ?? DEFAULT_CHANNEL_PREFS;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Held digest items
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface HeldItem {
  id: string;
  userId: string;
  strategyQualifiedId: string;
  notificationId: string | null;
  payload: Record<string, unknown>;
  importance: "info" | "warning" | "critical";
  heldBy: HeldBy;
  releaseAt: Date;
  createdAt: Date;
  attempts: number;
}

export interface NewHeldItem {
  userId: string;
  strategyQualifiedId: string;
  notificationId: string | null;
  payload: Record<string, unknown>;
  importance: "info" | "warning" | "critical";
  heldBy: HeldBy;
  releaseAt: Date;
}

export interface DigestStore {
  /** Hold one message; with `tx`, as part of that transaction. */
  insert(args: { item: NewHeldItem; tx?: Tx }): Promise<void>;
  /**
   * Atomically claim items whose `releaseAt` has passed and that nobody holds a
   * live claim on. Two pods calling this concurrently receive DISJOINT sets
   * (row locks with SKIP LOCKED). A claim older than `leaseMs` is reclaimable.
   */
  claimDue(args: {
    now: Date;
    claimToken: string;
    limit: number;
    leaseMs: number;
  }): Promise<HeldItem[]>;
  /**
   * Start the lease of claimed items again, right before they are sent. Returns
   * the ids this claim still holds; another pod took the others over.
   */
  renew(args: { ids: string[]; claimToken: string; now: Date }): Promise<Set<string>>;
  /**
   * Mark items delivered (or given up on) so no one claims them again; only the
   * current claimant may.
   */
  finish(args: {
    ids: string[];
    claimToken: string;
    now: Date;
  }): Promise<number>;
  /** Delete finished items older than `before` (bounded table growth). */
  pruneFinished(args: { before: Date }): Promise<number>;
  /** Give the claim back, to retry at `retryAt`; counts the failed attempt. */
  releaseForRetry(args: {
    ids: string[];
    claimToken: string;
    retryAt: Date;
  }): Promise<void>;
  /** Make every pending item of a user (optionally one channel) due now. */
  releaseNow(args: {
    userId: string;
    strategyQualifiedId?: string;
    now: Date;
  }): Promise<void>;
  /** Pending (held, undelivered) items of a user, for the settings UI. */
  countPending(args: {
    userId: string;
  }): Promise<Array<{ strategyQualifiedId: string; count: number }>>;
}

function toHeldItem(
  row: typeof schema.notificationDigestItems.$inferSelect,
): HeldItem {
  return {
    id: row.id,
    userId: row.userId,
    strategyQualifiedId: row.strategyQualifiedId,
    notificationId: row.notificationId,
    payload: row.payload,
    importance: row.importance as HeldItem["importance"],
    heldBy: row.heldBy as HeldBy,
    releaseAt: row.releaseAt,
    createdAt: row.createdAt,
    attempts: row.attempts,
  };
}

export function createDigestStore({ db }: { db: Db }): DigestStore {
  const t = schema.notificationDigestItems;
  return {
    async insert({ item, tx = db }) {
      await tx.insert(t).values(item);
    },

    async claimDue({ now, claimToken, limit, leaseMs }) {
      const staleBefore = new Date(now.getTime() - leaseMs);
      const due = db
        .select({ id: t.id })
        .from(t)
        .where(
          and(
            isNull(t.deliveredAt),
            lte(t.releaseAt, now),
            or(isNull(t.claimedAt), lt(t.claimedAt, staleBefore)),
          ),
        )
        .orderBy(t.releaseAt)
        .limit(limit)
        .for("update", { skipLocked: true });
      const rows = await db
        .update(t)
        .set({ claimedAt: now, claimToken })
        .where(inArray(t.id, due))
        .returning();
      return rows.map((row) => toHeldItem(row));
    },

    async renew({ ids, claimToken, now }) {
      if (ids.length === 0) return new Set();
      const kept = await db
        .update(t)
        .set({ claimedAt: now })
        .where(
          and(inArray(t.id, ids), eq(t.claimToken, claimToken), isNull(t.deliveredAt)),
        )
        .returning({ id: t.id });
      return new Set(kept.map((row) => row.id));
    },

    async finish({ ids, claimToken, now }) {
      if (ids.length === 0) return 0;
      const done = await db
        .update(t)
        .set({ deliveredAt: now })
        .where(
          and(
            inArray(t.id, ids),
            eq(t.claimToken, claimToken),
            isNull(t.deliveredAt),
          ),
        )
        .returning({ id: t.id });
      return done.length;
    },

    async pruneFinished({ before }) {
      const removed = await db
        .delete(t)
        .where(lt(t.deliveredAt, before))
        .returning({ id: t.id });
      return removed.length;
    },

    async releaseForRetry({ ids, claimToken, retryAt }) {
      if (ids.length === 0) return;
      await db
        .update(t)
        .set({
          claimedAt: null,
          claimToken: null,
          releaseAt: retryAt,
          attempts: sql`${t.attempts} + 1`,
        })
        .where(and(inArray(t.id, ids), eq(t.claimToken, claimToken)));
    },

    async releaseNow({ userId, strategyQualifiedId, now }) {
      await db
        .update(t)
        .set({ releaseAt: now })
        .where(
          and(
            eq(t.userId, userId),
            isNull(t.deliveredAt),
            ...(strategyQualifiedId
              ? [eq(t.strategyQualifiedId, strategyQualifiedId)]
              : []),
          ),
        );
    },

    async countPending({ userId }) {
      return db
        .select({
          strategyQualifiedId: t.strategyQualifiedId,
          count: sql<number>`count(*)::int`,
        })
        .from(t)
        .where(and(eq(t.userId, userId), isNull(t.deliveredAt)))
        .groupBy(t.strategyQualifiedId);
    },
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Threads
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export interface ThreadRoot {
  externalId: string;
  meta?: Record<string, string>;
}

export interface ThreadStore {
  /** Roots of ONE thread for many recipients: one query per fan-out. */
  loadRoots(args: {
    threadKey: string;
    userIds: string[];
  }): Promise<Map<string, Map<string, ThreadRoot>>>;
  /** Store or replace the root of (thread, channel, recipient). */
  saveRoot(args: {
    threadKey: string;
    strategyQualifiedId: string;
    userId: string;
    root: ThreadRoot;
  }): Promise<void>;
  /** Bump `updatedAt` so a live thread is not pruned. */
  touch(args: {
    threadKey: string;
    strategyQualifiedId: string;
    userId: string;
  }): Promise<void>;
  /**
   * Whether the person got another notification of the thread after this one:
   * a retry of the older message would then arrive out of order.
   */
  hasNewerMessage(args: {
    threadKey: string;
    userId: string;
    notificationId: string;
  }): Promise<boolean>;
  /** Delete roots idle since before `before`. */
  prune(args: { before: Date }): Promise<number>;
}

export function createThreadStore({ db }: { db: Db }): ThreadStore {
  const t = schema.notificationThreadMessages;
  return {
    async loadRoots({ threadKey, userIds }) {
      const result = new Map<string, Map<string, ThreadRoot>>();
      if (userIds.length === 0) return result;
      const rows = await db
        .select()
        .from(t)
        .where(and(eq(t.threadKey, threadKey), inArray(t.userId, userIds)));
      for (const row of rows) {
        const byStrategy = result.get(row.userId) ?? new Map();
        byStrategy.set(row.strategyQualifiedId, {
          externalId: row.externalId,
          ...(row.externalMeta ? { meta: row.externalMeta } : {}),
        });
        result.set(row.userId, byStrategy);
      }
      return result;
    },

    async hasNewerMessage({ threadKey, userId, notificationId }) {
      const n = schema.notifications;
      const own = alias(n, "own");
      const [newer] = await db
        .select({ id: n.id })
        .from(n)
        .innerJoin(
          own,
          and(eq(own.id, notificationId), gt(n.createdAt, own.createdAt)),
        )
        .where(and(eq(n.userId, userId), eq(n.collapseKey, threadKey)))
        .limit(1);
      return newer !== undefined;
    },

    async saveRoot({ threadKey, strategyQualifiedId, userId, root }) {
      const now = new Date();
      await db
        .insert(t)
        .values({
          threadKey,
          strategyQualifiedId,
          userId,
          externalId: root.externalId,
          externalMeta: root.meta ?? null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [t.threadKey, t.strategyQualifiedId, t.userId],
          set: {
            externalId: root.externalId,
            externalMeta: root.meta ?? null,
            updatedAt: now,
          },
        });
    },

    async touch({ threadKey, strategyQualifiedId, userId }) {
      await db
        .update(t)
        .set({ updatedAt: new Date() })
        .where(
          and(
            eq(t.threadKey, threadKey),
            eq(t.strategyQualifiedId, strategyQualifiedId),
            eq(t.userId, userId),
          ),
        );
    },

    async prune({ before }) {
      const removed = await db
        .delete(t)
        .where(lt(t.updatedAt, before))
        .returning({ key: t.threadKey });
      return removed.length;
    },
  };
}
