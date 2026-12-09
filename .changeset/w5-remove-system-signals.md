---
"@checkstack/catalog-common": minor
"@checkstack/triage-backend": minor
"@checkstack/ai-backend": minor
"@checkstack/incident-frontend": minor
"@checkstack/anomaly-frontend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/slo-frontend": minor
"@checkstack/dependency-frontend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/tracestream-frontend": minor
"@checkstack/telemetry-frontend": minor
"@checkstack/healthcheck-common": minor
---

BREAKING CHANGE: removed the deprecated `SystemSignalsSlot` and `SystemSignalsSlotContext` (slot id `plugin.catalog.system-signals`) from `@checkstack/catalog-common`, together with every in-tree filler and registration. Nothing rendered the slot since Home and the System health widget moved to `triage.getIssues`. Third-party plugins must drop their `createSlotExtension(SystemSignalsSlot, ...)` and contribute a `TriageIssueSource` from the backend instead.

BREAKING CHANGE: removed the legacy `systemSignalsExtensionPoint`, `SystemSignalsContributor`, `SystemSignalsContribution`, `SystemSignalsExtensionPoint` and `createGatedSystemSignalsContributor` from `@checkstack/ai-backend`, and the triage adapter for them (`draftsFromLegacyMap`, `LegacySystemSignalsContributor`, `LegacySystemSignalsMap`). The `system_issues` AI tool is unchanged: it is the projection of `triage.getIssues` and reads from triage. `createSystemAccessResolver` and `principalGrantedRuleIds` stay.

BREAKING CHANGE: removed `useLinkedStreamSignals` from `@checkstack/telemetry-frontend` and `deriveHealthcheckSignals` from `@checkstack/healthcheck-common` (their only consumers were the removed fillers). The `SystemSignal` / `SystemSignalsMap` value types and the other shared signal derivers stay.
