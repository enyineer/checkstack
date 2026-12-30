---
"@checkstack/ai-backend": patch
"@checkstack/backend-api": minor
---

A model service can no longer fill the memory of the server with its answer: an answer over 64 MB ends the turn with a clear error. An answer that breaks off while it streams is now reported and logged like other errors of the service.
