---
"@checkstack/tips-common": minor
"@checkstack/tips-backend": minor
"@checkstack/tips-frontend": minor
"@checkstack/common": minor
"@checkstack/catalog-common": minor
"@checkstack/catalog-frontend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/notification-common": minor
"@checkstack/anomaly-common": minor
"@checkstack/dashboard-frontend": minor
---

The "First steps" tour chapter is now owned by the platform (`tips.first-steps`) instead of the anomaly plugin. Plugins contribute steps to a chapter they do not own with `defineTourStepContribution`: the catalog adds "Add a system", health checks "Attach a health check" and notifications "Connect a notification channel", each gated by its own contract procedure (team grants included). The chapter shows when at least one step is usable, a missing plugin simply adds no step, and steps are ordered by `order`. Stored progress and "don't ask again" for `anomaly.first-steps` move to the new id in a forward migration, and old `?chapter=anomaly.first-steps` links still open it.

The tour is also isolated from the app: each tour surface has its own error boundary, malformed contributions are skipped with a console warning, and `planUsableGate` treats a missing gate as not usable instead of throwing.
