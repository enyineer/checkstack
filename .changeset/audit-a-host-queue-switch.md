---
"@checkstack/backend": patch
---

Saving the queue settings no longer blocks a queue whose running job adds another job to the same queue, as on-call pages and delivery retries do. New jobs go to the new queue at once. Saving waits up to 30 seconds for running jobs; longer ones finish in the background.
