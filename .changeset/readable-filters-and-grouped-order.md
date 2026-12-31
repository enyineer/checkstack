---
"@checkstack/automation-backend": patch
"@checkstack/automation-common": patch
"@checkstack/common": patch
"@checkstack/problems-backend-api": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/ai-backend": patch
---

Run explanations name the systems and environments a filter mentions instead of showing their ids.

Notifications, triggers and templates say that something "keeps failing" or "keeps coming back" instead of "flapping"; the ids stay the same.

The grouped systems list orders each group worst first, like the table, and shows its size as "6 systems".
