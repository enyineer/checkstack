---
"@checkstack/triage-common": minor
"@checkstack/triage-backend": minor
"@checkstack/triage-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/dashboard-frontend": patch
---

Team members without global rules get Home's "Needs attention" queue and the right system status.

- `triage.getIssues` and `triage.getIssueCount` now declare `parentRecord` on `catalog.system`: the issues rule is held globally, or satisfied by a team grant on a system. Such a caller sees issues only for the systems its team grants let it read; a caller with neither is refused.
- Both outputs gain `systemStatuses` (system id to issue verdict), the key the access middleware authorizes on.
- The system page header, Home's queue, the Systems list, the dependency rails, the dashboard health section and the Home badge gate on the contract (`useProcedureAccess`) instead of the global issues rule, so a team member no longer sees "Up" on a system that is down.
- The health status reads on the dependency panels, the Health checks page and its landing stat gate on `getBulkSystemHealthStatus` / `getBulkSystemHealthMatrix` instead of the global status rule, so team members see their systems' status there too.
- Home's task strip stays on the issues rule and no longer fires a refused call for a team member.
