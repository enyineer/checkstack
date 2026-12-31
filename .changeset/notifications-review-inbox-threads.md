---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/frontend-api": patch
"@checkstack/catalog-backend": patch
---

Fix silent truncation in notifications and group the inbox on the server.

- The inbox and bell paged raw rows and grouped them in the browser, so threads were split across pages and counts were wrong. New `getNotificationThreads` pages over threads (exact `count` / `unreadCount`, up to 25 members each), `markAsRead` accepts `threadKey`, and `deleteNotificationThread` removes a thread.
- The catalog notification-access resolver sent every system id to auth in one call (cap 500), so above 500 systems every group was hidden. It now chunks.
- The bulk subscription status query over 500 ids failed silently and every bell showed unsubscribed. It now chunks.
- `notifyForSubscription` accepted at most 100 resource keys and `NotificationSubjectsInput` 50 subjects, silently dropping large incidents. Limits are raised, and `fields` / `imageUrl` are accepted additively.
- The bell no longer unmounts its popover while loading, and the test notification no longer hard-codes a settings path.
- `@checkstack/frontend-api` re-exports `useQuery`.
