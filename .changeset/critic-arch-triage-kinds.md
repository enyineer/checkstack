---
"@checkstack/triage-common": major
"@checkstack/triage-backend": major
"@checkstack/triage-frontend": minor
"@checkstack/anomaly-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/logstream-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/tracestream-backend": patch
---

Triage issue kinds are contributed by the owning plugins. Each source declares its kind with `defineTriageIssueKind` (label, verdict reason, primary action, and the kinds it `demotes` or `absorbs`), and triage applies maintenance demotion and incident folding from those relations. Served issues carry `kindLabel`, `kindReason` and `primaryActionLabel`.

BREAKING CHANGES:
- `TriageIssueKindSchema` is an open snake_case id instead of a closed enum. Existing kind values are unchanged.
- `TriageIssueSource.kind` (and `createLinkedStreamTriageSource`'s `kind`) is a `TriageIssueKindDefinition` from `defineTriageIssueKind`, not a string.
- `applyMaintenance` and `foldIntoIncidents` are replaced by `applyDemotions` and `applyFolding`, which take the declared kinds.
- `TriageIssue` requires `kindLabel` and `kindReason`. `verdictReason` reads `kindReason`.
