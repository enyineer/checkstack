---
"@checkstack/catalog-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/anomaly-backend": minor
"@checkstack/status-page-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/gitops-backend": minor
"@checkstack/maintenance-backend": minor
---

SLO, anomaly, status page, automation run and GitOps changes now emit the system hub and triage change signal, so the system page and Home refresh live.

- SLO and anomaly relay their domain signals through `withSystemSituationRelay`.
- New platform hooks `statusPageHooks.systemReferencesChanged`, `automationHooks.runChanged` and `gitopsHooks.syncEventRecorded`; catalog adapts them in `createPlatformChangeContributors()` (catalog-backend now depends on status-page-backend).
- Automation actions that write maintenance through the entity handle now invalidate the cache and broadcast `maintenance.updated` (`MaintenanceActionDeps.onChanged`).
