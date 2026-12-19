---
"@checkstack/notification-backend": patch
---

External-audience sink delivery is idempotent per (sink, idempotency key). Each sink claims its own (resource type, key) in Postgres before it runs, so a retried outbox delivery reaches no sink twice, and a failed send releases its claim so a later retry attempts it again instead of losing it.
