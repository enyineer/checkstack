---
"@checkstack/slo-backend": patch
---

A GitOps sync that changes an existing SLO's `systemRef` or `healthcheckRef` now fails with an error naming the field (the API cannot move an SLO either) instead of silently keeping the old target and reporting the sync as applied.
