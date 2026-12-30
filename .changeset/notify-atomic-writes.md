---
"@checkstack/notification-backend": patch
"@checkstack/problems-backend": patch
---

A resource's notification parents are replaced in one transaction, so a message
sent meanwhile still reaches followers of the group. The sweep for ended mutes
looks at every muted problem, not only the first 500.
