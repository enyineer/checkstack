---
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-common": minor
---

A strategy can declare `readiness()` so a node that cannot run it is listed with `unavailableReason` instead of failing runs silently, and `capabilities.heavy` so every run of an expensive strategy (a browser) takes a slot in the single-flight slow-check lane. Run captures gain an `image` section (field flag `x-capture-images`), shown in the run envelope as a binary body, for per-step screenshots.
