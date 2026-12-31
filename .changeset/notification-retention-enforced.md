---
"@checkstack/notification-backend": patch
---

Notification retention is now applied. The retention setting (off by default) was stored but never enforced; a daily once-per-cluster job (`notification-retention-purge`) now deletes notifications older than the configured number of days, in batches of 1000 through a new `notifications_created_idx` index (migration `0010`) so a large table is not locked.
