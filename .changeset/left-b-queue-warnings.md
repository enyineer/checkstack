---
"@checkstack/queue-api": minor
"@checkstack/backend": patch
"@checkstack/queue-frontend": patch
---

Warnings about moving to another queue name the schedule the way people know it instead of showing its id. A schedule that could not be moved to the new queue is no longer removed from the old one, so it is not lost.
