---
"@checkstack/triage-common": major
"@checkstack/triage-backend": minor
"@checkstack/catalog-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/dependency-backend": patch
"@checkstack/healthcheck-backend": patch
---

A system that is down only because a dependency is down now says "Down" everywhere. Before, the Systems list, the sidebar and the public status page could say "No data" while the page of the system said "Down".

The page of such a system names the reason ("payments-service is down"), and its overview no longer says that there is no status to show.

The dependency map and its list show "Maintenance" for a system in maintenance, like every other page.

BREAKING CHANGES: `verdictsFromGroups` and `sinceFromGroups` need the new field `downstream` of a group (each affected system with its `systemId`, `status` and `since`) and include those systems. The answer of `triage.getIssues` has the field next to `downstreamSystemIds`. The titles of dependency issues are shorter: "payments-service is down" instead of "Dependency payments-service is down".
