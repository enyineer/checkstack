---
"@checkstack/healthcheck-backend": minor
---

Assigning a health check to a satellite that reported its strategy as not ready (for example a browser check on a satellite without a browser) is refused with a `BAD_REQUEST` naming the satellite and the reason. The guard lives in the shared write path, so the API, GitOps and "Test now" with a satellite all enforce it. A satellite that never reported (an older agent) is not refused.
