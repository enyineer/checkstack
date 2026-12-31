---
"@checkstack/integration-jira-backend": patch
---

The "Mirror Jira issues as incidents" template now looks up the open incident for the issue with a `find_artifact` step (keyed by the issue) instead of relying on earlier-run artifacts, so an issue whose incident was already resolved gets no further updates. Existing automations built from the old template keep working unchanged.
