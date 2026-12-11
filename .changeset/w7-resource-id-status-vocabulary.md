---
"@checkstack/common": major
"@checkstack/ui": major
"@checkstack/ai-common": major
"@checkstack/announcement-common": major
"@checkstack/auth-common": major
"@checkstack/automation-common": major
"@checkstack/catalog-common": major
"@checkstack/dashboards-common": major
"@checkstack/dependency-common": major
"@checkstack/gitops-common": major
"@checkstack/integration-common": major
"@checkstack/logstream-common": major
"@checkstack/metricstream-common": major
"@checkstack/navigation-common": major
"@checkstack/notification-common": major
"@checkstack/pluginmanager-common": major
"@checkstack/script-packages-common": major
"@checkstack/secrets-common": major
"@checkstack/telemetry-common": major
"@checkstack/tracestream-common": major
"@checkstack/triage-common": major
"@checkstack/ai-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-frontend": patch
---

One public id schema, and one status vocabulary in the UI kit.

Every id in a public contract input is now `ResourceIdSchema` from `@checkstack/common` (a non-empty string of at most 255 characters, `MAX_RESOURCE_ID_CHARS`). The per-package id schemas and ad-hoc `.max(200)` / `.max(255)` / `.max(300)` bounds are replaced, and a repo-wide test (`scripts/id-bounds.test.ts`) fails when any contract input accepts an unbounded id. The in-repo frontends move from the removed tone vocabulary to the status model (`StatusKind` / `StatusOrNeutral`) with unchanged visuals.

BREAKING CHANGES:
- @checkstack/common: removed `idSchema` and the `Id` type; use `ResourceIdSchema`.
- @checkstack/telemetry-common: no longer re-exports `ResourceIdSchema` / `MAX_RESOURCE_ID_CHARS`; import them from `@checkstack/common`.
- Every id input (`id`, `ids`, `*Id`, `*Ids`) is limited to 1-255 characters. Where a contract allowed up to 200 characters the limit is loosened to 255; an empty or longer id is rejected with `BAD_REQUEST`.
- @checkstack/ui: removed `StatusPillTone`, `pillToneKind` and `StatusTone` (`ok`, `warn`, `down`, `unknown`, `info`). `StatusPill` takes `status: StatusOrNeutral` instead of `tone` (`ok` -> `up`, `warn` -> `degraded`, `down` -> `down`, `unknown` -> `nodata`, `info` -> `neutral`), and a `DataTableFacetOption` colours its pill with `status?: StatusKind`.
