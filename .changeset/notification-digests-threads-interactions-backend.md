---
"@checkstack/notification-backend": minor
---

Quiet hours and digests for external channels (per user, with a time zone; hourly and daily digest modes; critical bypass), delivered by a minute-by-minute job that claims rows with FOR UPDATE SKIP LOCKED so a digest is sent exactly once across pods. Threaded incident and maintenance updates store the external message id per thread, channel and recipient. Chat interaction callbacks at /api/notification/interactions/<strategy> verify the platform signature, reject replays, map the clicker through a confirmed link and run the action as that user. Adds the acknowledge-action registry, new tables (migration 0009), the delivery attempts filters (channel, status, time range) and an AI guidance section.
