import type { NotificationThread } from "@checkstack/notification-common";

/** True when the thread holds more than one notification ("+N updates"). */
export function isThreadCollapsed({
  thread,
}: {
  thread: Pick<NotificationThread, "count">;
}): boolean {
  return thread.count > 1;
}

/**
 * Footnote for a thread timeline that does not list every member. The server
 * caps the members it returns per thread but always reports the full `count`,
 * so a long-running thread says so instead of looking complete.
 */
export function timelineTruncationNote({
  thread,
}: {
  thread: Pick<NotificationThread, "count" | "notifications">;
}): string | undefined {
  const hidden = thread.count - thread.notifications.length;
  if (hidden <= 0) return undefined;
  return `${hidden} older ${hidden === 1 ? "update is" : "updates are"} not shown.`;
}

/**
 * Patch a cached page of threads after marking read: one thread by key, or
 * every thread when no key is given. Returns the same shape, so it is usable
 * as an optimistic `setQueryData` update.
 */
export function markThreadsRead<
  T extends {
    key: string;
    unreadCount: number;
    representative: { isRead: boolean };
    notifications: { isRead: boolean }[];
  },
>({ items, threadKey }: { items: readonly T[]; threadKey?: string }): T[] {
  return items.map((thread) =>
    threadKey === undefined || thread.key === threadKey
      ? {
          ...thread,
          unreadCount: 0,
          representative: { ...thread.representative, isRead: true },
          notifications: thread.notifications.map((n) => ({ ...n, isRead: true })),
        }
      : thread,
  );
}
