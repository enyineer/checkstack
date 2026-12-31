---
"@checkstack/problems-backend": minor
"@checkstack/queue-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/gitops-backend": patch
---

`deferProblemKind` bounds calls made before the kind is registered: at most 100 wait at once and each waits at most 5 minutes (configurable with `{ maxPending, waitMs }`); a call past either bound is rejected with an error naming the kind instead of hanging. `registerOn` now takes `{ logger }` and logs how many calls waited (warning) and how many were rejected (error), so a report wired before `init` is no longer silent.
