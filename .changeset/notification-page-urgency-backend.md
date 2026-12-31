---
"@checkstack/notification-backend": minor
---

Pages: `decideDelivery` takes `urgency` and always sends a page (ignores quiet hours, hourly and daily digests and the recipient's critical-bypass setting). New `notifyUsers` handler with a page fan-out that is awaited and reports per-channel results, plus guard tests that every delivery decision passes the urgency and that a page is never written to the digest store.

State and scale: no new state. A page is stored as an in-app notification row (Postgres, deduped per recipient on the idempotency key) and its delivery attempts as before; every pod answers the same.
