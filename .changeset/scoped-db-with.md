---
"@checkstack/backend": patch
"@checkstack/notification-backend": patch
---

A query that starts with `WITH` (`db.with(...).select()`) now runs in the plugin's own database schema. Before, it looked in the wrong place and failed. The list of notification channels was affected: every channel said that its state is unknown.

A database method that the platform cannot run in the plugin's schema now fails with a clear message instead of running without it.
