---
"@checkstack/common": minor
"@checkstack/ai-backend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/auth-backend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-backend": patch
"@checkstack/automation-frontend": patch
"@checkstack/backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/integration-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/problems-backend": patch
"@checkstack/satellite": patch
"@checkstack/satellite-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/scripts": patch
"@checkstack/secrets-frontend": patch
"@checkstack/slo-backend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/telemetry-frontend": patch
"@checkstack/tracestream-backend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/ui": patch
"@checkstack/auth-ldap-backend": patch
"@checkstack/integration-jira-backend": patch
---

Count nouns are now pluralised through `countLabel` instead of a hard-coded
plural, so the UI never prints "1 runs", "Delete 1 systems", "1 spans" or
"1 records".

`@checkstack/common` exports `countLabel({ count, singular, plural? })`, which
returns "1 run" / "3 runs" (the plural defaults to the singular plus "s";
irregular nouns such as "series" pass `plural` explicitly). Every frontend,
common and backend surface that interpolated a count before a plural noun now
uses it, and the delete-confirm dialogs read "Delete this system?" instead of
"these 1 systems". A new `scripts/count-plurals.test.ts` guard fails on any
count interpolation followed by a plural noun in a frontend or common source.
