import type { SafeDatabase } from "@checkstack/backend-api";
import {
  asc,
  eq,
  and,
  count,
  countDistinct,
  desc,
  inArray,
  lt,
  lte,
  max,
  sql,
  getTableColumns,
} from "drizzle-orm";
import { THREAD_MEMBER_LIMIT } from "@checkstack/notification-common";
import * as schema from "./schema";

// --- Internal service functions for router (not namespaced) ---

/**
 * Get notifications for a user (for router use)
 */
export async function getUserNotifications(
  db: SafeDatabase<typeof schema>,
  userId: string,
  options: { limit: number; offset: number; unreadOnly: boolean }
): Promise<{
  notifications: (typeof schema.notifications.$inferSelect)[];
  total: number;
}> {
  const conditions = [eq(schema.notifications.userId, userId)];

  if (options.unreadOnly) {
    conditions.push(eq(schema.notifications.isRead, false));
  }

  const whereClause = and(...conditions);

  const [notificationsResult, countResult] = await Promise.all([
    db
      .select()
      .from(schema.notifications)
      .where(whereClause)
      .orderBy(desc(schema.notifications.createdAt))
      .limit(options.limit)
      .offset(options.offset),
    db.select({ count: count() }).from(schema.notifications).where(whereClause),
  ]);

  return {
    notifications: notificationsResult,
    total: countResult[0]?.count ?? 0,
  };
}

/**
 * SQL expression for the inbox thread a notification belongs to: its collapse
 * key, or its own id when it has none. Matches the unread badge's grouping.
 */
const threadKeyExpr = sql<string>`COALESCE(${schema.notifications.collapseKey}, ${schema.notifications.id}::text)`;

type NotificationRow = typeof schema.notifications.$inferSelect;

export interface NotificationThreadRows {
  key: string;
  /** Members of the thread, newest first (capped at THREAD_MEMBER_LIMIT). */
  members: NotificationRow[];
  /** Full size of the thread (matching the unread filter when set). */
  count: number;
  unreadCount: number;
}

/**
 * One page of the inbox, paginated by THREAD (collapse group), newest thread
 * first. Pagination happens on the grouped set in SQL so a thread is never split
 * across pages and `total` counts what the user sees as cards. Set-based: one
 * grouped page query, one count, one windowed member query regardless of page
 * size.
 */
export async function getUserNotificationThreads(
  db: SafeDatabase<typeof schema>,
  userId: string,
  options: { limit: number; offset: number; unreadOnly: boolean },
): Promise<{ threads: NotificationThreadRows[]; total: number }> {
  const conditions = [eq(schema.notifications.userId, userId)];
  if (options.unreadOnly) {
    conditions.push(eq(schema.notifications.isRead, false));
  }
  const whereClause = and(...conditions);

  const newest = max(schema.notifications.createdAt);
  const [pageRows, totalRows] = await Promise.all([
    db
      .select({
        key: threadKeyExpr,
        count: count(),
        unreadCount: sql<number>`count(*) filter (where ${schema.notifications.isRead} = false)`.mapWith(
          Number,
        ),
      })
      .from(schema.notifications)
      .where(whereClause)
      .groupBy(threadKeyExpr)
      .orderBy(desc(newest), threadKeyExpr)
      .limit(options.limit)
      .offset(options.offset),
    db
      .select({ total: countDistinct(threadKeyExpr) })
      .from(schema.notifications)
      .where(whereClause),
  ]);
  const total = totalRows[0]?.total ?? 0;
  if (pageRows.length === 0) return { threads: [], total };

  const ranked = db
    .select({
      ...getTableColumns(schema.notifications),
      threadKey: threadKeyExpr.as("thread_key"),
      rank: sql<number>`row_number() over (partition by ${threadKeyExpr} order by ${schema.notifications.createdAt} desc, ${schema.notifications.id} desc)`
        .mapWith(Number)
        .as("rank"),
    })
    .from(schema.notifications)
    .where(
      and(whereClause, inArray(threadKeyExpr, pageRows.map((r) => r.key))),
    )
    .as("ranked");
  const memberRows = await db
    .select()
    .from(ranked)
    .where(lte(ranked.rank, THREAD_MEMBER_LIMIT))
    .orderBy(desc(ranked.createdAt), desc(ranked.id));

  return {
    threads: assembleThreads({
      pageRows,
      memberRows: memberRows.map(({ threadKey, rank: _rank, ...row }) => ({
        threadKey,
        row,
      })),
    }),
    total,
  };
}

/**
 * Pure join of the page's grouped rows with their member rows, keeping the
 * page order. Members arrive in any order and are sorted newest first.
 */
export function assembleThreads({
  pageRows,
  memberRows,
}: {
  pageRows: ReadonlyArray<{ key: string; count: number; unreadCount: number }>;
  memberRows: ReadonlyArray<{ threadKey: string; row: NotificationRow }>;
}): NotificationThreadRows[] {
  const byThread = new Map<string, NotificationRow[]>();
  for (const { threadKey, row } of memberRows) {
    const list = byThread.get(threadKey) ?? [];
    list.push(row);
    byThread.set(threadKey, list);
  }
  const threads: NotificationThreadRows[] = [];
  for (const page of pageRows) {
    const members = (byThread.get(page.key) ?? []).toSorted(
      (a, b) =>
        b.createdAt.getTime() - a.createdAt.getTime() ||
        (a.id < b.id ? 1 : -1),
    );
    // A thread with no member rows (deleted between the two reads) is skipped.
    if (members.length === 0) continue;
    threads.push({
      key: page.key,
      members,
      count: page.count,
      unreadCount: page.unreadCount,
    });
  }
  return threads;
}

/**
 * Get unread count for a user, counted by collapse group so the bell
 * badge matches the number of cards the user actually sees in the
 * notifications list. Notifications without a collapse key each count
 * as their own group via `COALESCE(collapse_key, id::text)`.
 */
export async function getUnreadCount(
  db: SafeDatabase<typeof schema>,
  userId: string
): Promise<number> {
  const result = await db
    .select({
      count: countDistinct(
        sql`COALESCE(${schema.notifications.collapseKey}, ${schema.notifications.id}::text)`
      ),
    })
    .from(schema.notifications)
    .where(
      and(
        eq(schema.notifications.userId, userId),
        eq(schema.notifications.isRead, false)
      )
    );

  return result[0]?.count ?? 0;
}

/**
 * Mark notification(s) as read
 */
export async function markAsRead(
  db: SafeDatabase<typeof schema>,
  userId: string,
  notificationId?: string,
  threadKey?: string,
): Promise<void> {
  const whereClause = notificationId
    ? and(
        eq(schema.notifications.id, notificationId),
        eq(schema.notifications.userId, userId)
      )
    : threadKey
      ? and(
          eq(schema.notifications.userId, userId),
          sql`${threadKeyExpr} = ${threadKey}`,
        )
      : eq(schema.notifications.userId, userId);

  await db
    .update(schema.notifications)
    .set({ isRead: true })
    .where(whereClause);
}

/**
 * Delete a notification
 */
export async function deleteNotification(
  db: SafeDatabase<typeof schema>,
  userId: string,
  notificationId: string
): Promise<void> {
  await db
    .delete(schema.notifications)
    .where(
      and(
        eq(schema.notifications.id, notificationId),
        eq(schema.notifications.userId, userId)
      )
    );
}

/**
 * Delete every notification of one inbox thread of a user.
 */
export async function deleteNotificationThread(
  db: SafeDatabase<typeof schema>,
  userId: string,
  threadKey: string,
): Promise<void> {
  await db
    .delete(schema.notifications)
    .where(
      and(
        eq(schema.notifications.userId, userId),
        sql`${threadKeyExpr} = ${threadKey}`,
      ),
    );
}

/**
 * Get all notification groups
 */
export async function getAllGroups(
  db: SafeDatabase<typeof schema>
): Promise<(typeof schema.notificationGroups.$inferSelect)[]> {
  return db.select().from(schema.notificationGroups);
}

/**
 * Get user's subscriptions with enriched group details
 */
export async function getEnrichedUserSubscriptions(
  db: SafeDatabase<typeof schema>,
  userId: string
): Promise<
  {
    groupId: string;
    groupName: string;
    groupDescription: string;
    ownerPlugin: string;
    subscribedAt: Date;
  }[]
> {
  const result = await db
    .select({
      groupId: schema.notificationSubscriptions.groupId,
      groupName: schema.notificationGroups.name,
      groupDescription: schema.notificationGroups.description,
      ownerPlugin: schema.notificationGroups.ownerPlugin,
      subscribedAt: schema.notificationSubscriptions.subscribedAt,
    })
    .from(schema.notificationSubscriptions)
    .innerJoin(
      schema.notificationGroups,
      eq(schema.notificationSubscriptions.groupId, schema.notificationGroups.id)
    )
    .where(eq(schema.notificationSubscriptions.userId, userId));

  return result;
}

/**
 * Subscribe user to a group
 */
export async function subscribeToGroup(
  db: SafeDatabase<typeof schema>,
  userId: string,
  groupId: string
): Promise<void> {
  // First verify the group exists
  const group = await db
    .select({ id: schema.notificationGroups.id })
    .from(schema.notificationGroups)
    .where(eq(schema.notificationGroups.id, groupId))
    .limit(1);

  if (group.length === 0) {
    throw new Error(`Notification group '${groupId}' does not exist`);
  }

  await db
    .insert(schema.notificationSubscriptions)
    .values({
      userId,
      groupId,
    })
    .onConflictDoNothing();
}

/**
 * Unsubscribe user from a group
 */
export async function unsubscribeFromGroup(
  db: SafeDatabase<typeof schema>,
  userId: string,
  groupId: string
): Promise<void> {
  await db
    .delete(schema.notificationSubscriptions)
    .where(
      and(
        eq(schema.notificationSubscriptions.userId, userId),
        eq(schema.notificationSubscriptions.groupId, groupId)
      )
    );
}

/** Rows deleted per statement, so a large backlog never holds a long lock. */
export const RETENTION_PURGE_BATCH_SIZE = 1000;

/**
 * Purge notifications older than the retention window, in batches.
 *
 * Each batch selects the oldest expired ids through the `created_at` index and
 * deletes just those, so no statement scans or locks the whole table. Returns
 * the number of rows deleted. Does nothing when retention is disabled.
 */
export async function purgeOldNotifications({
  db,
  enabled,
  retentionDays,
  now = new Date(),
  batchSize = RETENTION_PURGE_BATCH_SIZE,
}: {
  db: SafeDatabase<typeof schema>;
  enabled: boolean;
  retentionDays: number;
  now?: Date;
  batchSize?: number;
}): Promise<number> {
  if (!enabled) {
    return 0;
  }

  const cutoffDate = new Date(now.getTime() - retentionDays * 86_400_000);
  let total = 0;
  let batch: { id: string }[];
  do {
    batch = await db
      .select({ id: schema.notifications.id })
      .from(schema.notifications)
      .where(lt(schema.notifications.createdAt, cutoffDate))
      .orderBy(asc(schema.notifications.createdAt))
      .limit(batchSize);
    if (batch.length > 0) {
      await db.delete(schema.notifications).where(
        inArray(
          schema.notifications.id,
          batch.map((row) => row.id),
        ),
      );
      total += batch.length;
    }
  } while (batch.length >= batchSize);

  return total;
}
