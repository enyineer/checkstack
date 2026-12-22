---
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/ai-backend": patch
"@checkstack/announcement-backend": patch
"@checkstack/anomaly-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/cache-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/integration-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/queue-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/secrets-backend": patch
---

Scripts, pipelines and SDK clients written for Checkstack 0.x keep working. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) answer the way 0.x did: a renamed procedure is still found, a renamed input field is still understood and a response still holds the fields it had. A procedure whose feature is gone answers `410` with what to use instead. The versioned paths (`/api/<plugin>/v1/...`) are unchanged.

- New in `@checkstack/backend-api`: the `LegacyApi` type with `legacyRename`, `legacyInputFields`, `legacyBareId`, `legacyOutput`, `legacyWholeList` and `legacyGone`, passed as `rpc.registerRouter({ router, contract, legacyApi })`.
- A test compares the recorded 0.149.0 contracts with the current ones, so a difference cannot ship without a translation.
