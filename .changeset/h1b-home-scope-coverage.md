---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/catalog-backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/notification-backend": minor
---

Home scope reads and coverage gaps. `triage.getScopeSystemIds({ scope, environmentId })` returns the systems of a Home scope that the caller may see problems for (the set `getIssues` reads), so other Home sections ask about the same systems. `triage.getCoverageGaps({ scope, environmentId })` returns `{ items, partial }`: counts of systems without something a system should have, zero counts omitted, one failing contributor never failing the call (`partial` is then true). Plugins contribute a gap through the new `homeCoverageGapExtensionPoint`; the catalog contributes `no-owner`, health checks `no-checks` and notifications `no-alert-route` (a system nobody would be told about: no follow, not a mute, by a person or by a team with a verified, enabled channel, on it, on a group above it or on everything). `@checkstack/notification-backend` now depends on `@checkstack/triage-backend`.
