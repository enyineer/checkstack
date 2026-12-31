---
"@checkstack/voice-backend": patch
---

Preparing a call flow's voice clips no longer fails while no voice engine is installed or ready. The job now skips; installing an engine or choosing a voice queues a fresh render once each server has the engine. Previously the job retried six times and then showed up as a failed job in the queue admin.
