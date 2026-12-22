---
"@checkstack/common": major
"@checkstack/ui": major
"@checkstack/tips-frontend": major
"@checkstack/backend": minor
"@checkstack/backend-api": major
"@checkstack/problems-backend-api": minor
"@checkstack/problems-backend": minor
"@checkstack/frontend-api": major
"@checkstack/catalog-common": patch
"@checkstack/catalog-frontend": patch
"@checkstack/automation-backend": patch
"@checkstack/integration-webhook-backend": patch
"@checkstack/backstage-backend": patch
"@checkstack/backstage-frontend": patch
"@checkstack/ai-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/dependency-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/incident-common": patch
"@checkstack/maintenance-common": patch
"@checkstack/oncall-common": patch
"@checkstack/healthcheck-push-common": patch
"@checkstack/triage-backend-api": patch
"@checkstack/triage-common": patch
"@checkstack/healthcheck-backend-api": patch
---

Clearer failures, and small fixes to what plugins build on.

- A failed database query is logged with its reason, and a rejected request names the field that was wrong.
- A system's Overview no longer stays blank for eight seconds because of one card that does not report its state.
- Switching the cache backend is saved before it takes effect, so a failed save leaves every server on the old one.
- A readiness probe that hangs is reported as failed after five seconds.
- The id of a request (`x-correlation-id`) follows it into other plugins. An id that is not a plain token of at most 128 characters is replaced.
- Refreshing a read you may not see, or that is switched off, sends nothing.

BREAKING CHANGES:
- `instanceAccess: { by: "id", param }` is now `{ by: "id", idParam }`, the name every other mode uses.
- `useInitOnceForKey` takes one object: `{ value, key, onInit }`.
- `<Tip>` and `<TipBanner>` require `gate`.
- `CORRELATION_ID_HEADER` is exported by `@checkstack/common`, not `@checkstack/backend-api`.
- `enabled` of a gated query is a boolean; a function never worked.
- A `clear` problem report no longer needs `severity`.
