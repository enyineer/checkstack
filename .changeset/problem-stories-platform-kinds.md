---
"@checkstack/queue-common": minor
"@checkstack/queue-backend": minor
"@checkstack/queue-frontend": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-backend": minor
"@checkstack/satellite-frontend": minor
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-backend": minor
"@checkstack/script-packages-frontend": minor
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
"@checkstack/gitops-frontend": minor
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
"@checkstack/automation-frontend": minor
"@checkstack/integration-webhook-common": minor
"@checkstack/integration-webhook-backend": minor
"@checkstack/integration-webhook-frontend": minor
---

Problem stories for the platform kinds. Every report and close of "Queue lag", "Satellite offline", "Script package vulnerability", "GitOps sync failing", "Automation failing", "Automation problem" and "Webhook deliveries failing" now carries a plain-language story: a headline that names the real subject (for example "Automation 'Page on-call for checkout' failed 3 times in a row at step 'Send Slack message'"), findings named after the failing thing with human field names and units, stable ids, and links (subject, "Open run" / "Open GitOps provider" / "Open satellite" / "Open queue settings", related). Each owning frontend plugin registers a story link resolver for its namespace (`queue`, `satellite`, `script-packages`, `gitops`, `automation`) that hides links the caller may not read.

- Automation: a failed run's story names the failed step by its action display name and counts the failed runs in a row.
- GitOps: the problem title, summary and notification now use the provider type's display name ("GitHub acme/infra") instead of the raw provider type id; the evidence records it as `typeLabel`.
- The evidence renderers of old problems no longer show plugin ids (the GitOps provider type, the automation trigger event id).
