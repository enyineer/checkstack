---
"@checkstack/backend-api": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": minor
"@checkstack/logstream-frontend": minor
---

One alert per log pattern. Collectors may implement `checkDuplicate`; `validateConfiguration` reports it and `createConfiguration` / `createAndAssign` reject a duplicate with `CONFLICT` (editing is only covered by `validateConfiguration`). The new `logstream.listPatternAlerts` procedure looks up a pattern's alerts on the server as the caller, replacing the browser-side filter. The "Alert when this pattern appears" dialog shows and links an existing alert instead of the form, and the bell is hidden for users who cannot create a health check and manage a system. The guidance `logstream.log-pattern-alerts` mentions the duplicate check.
