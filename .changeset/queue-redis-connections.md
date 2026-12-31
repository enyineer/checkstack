---
"@checkstack/queue-bullmq-backend": minor
---

The BullMQ queue needs three Redis connections per pod instead of several hundred. All idle workers wait for jobs on one shared connection, so the number no longer grows with the plugins you install, and a small managed Redis is enough.
