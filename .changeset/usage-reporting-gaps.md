---
"@checkstack/usage-reporting-common": minor
"@checkstack/usage-reporting-backend": patch
"@checkstack/usage-reporting-frontend": patch
"@checkstack/ai-backend": patch
---

Usage reporting closes its known gaps. The Home page is now counted (page id `home`, a closed shell id next to `<pluginId>.<routeName>`). The browser sends its last batch with a `keepalive` request when the page is hidden or closed. Keys dropped by the per-day caps or a full buffer are counted and reported in the new optional `usage.dropped` field (older Workers and clients stay compatible). The per-day key caps in the Postgres store are enforced atomically under a per-day advisory lock, so several pods cannot exceed them. The docs index reflects the updated usage reporting pages.

State and scale: the counters, the caps and the dropped counter all live in the shared Postgres tables, so every pod reads the same answer; nothing new is pod-local.
