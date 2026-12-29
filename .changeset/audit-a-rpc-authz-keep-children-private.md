---
"@checkstack/auth-common": minor
"@checkstack/backend-api": minor
"@checkstack/test-utils-backend": minor
"@checkstack/test-utils-frontend": minor
"@checkstack/backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/auth-backend": minor
"@checkstack/catalog-backend": patch
"@checkstack/catalog-common": patch
---

Deleting a private system no longer makes what was attached to it visible. An incident, a maintenance, a health check or anything else that was private only through the system becomes private itself, and the teams of the system keep the role they had on it. If that cannot be stored, the system is not deleted.

The same now happens when an edit takes something off its last system: a health check that is unassigned, a log, metric or trace stream that is unlinked, or a status page that stops showing any system stays private and keeps its teams. Switch off **Private** in its **Access** section to make it visible.

A plugin that deletes an object other things are attached to calls the new service procedure `auth.keepChildrenPrivate` first. A plugin whose objects inherit access from a system calls `registration.beforeLinksChange({ id, parentIds })` before an edit that can remove a link.
