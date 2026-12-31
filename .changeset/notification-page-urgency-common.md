---
"@checkstack/notification-common": minor
---

New service-only procedure `notifyUsers`: notify named users, optionally as a page (`urgency: "page"`, always critical, bypasses quiet hours and digests, returns per-channel delivery results). Idempotent per recipient on `idempotencyKey`.
