---
"@checkstack/healthcheck-frontend": minor
"@checkstack/slo-frontend": minor
"@checkstack/incident-common": major
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-common": major
"@checkstack/maintenance-frontend": minor
"@checkstack/anomaly-frontend": minor
"@checkstack/dependency-frontend": minor
"@checkstack/dashboards-frontend": minor
"@checkstack/logstream-frontend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/tracestream-frontend": minor
---

Contribute to the system hub page instead of the old system detail slots.

- Health checks: Checks tab, Overview card, "Add health check" menu action.
- SLOs: SLOs tab, Overview card, "Add SLO".
- Incidents: Incidents tab (replaces the per-system history page), open-incidents Overview card, "Open INC-n" / "Declare incident" banner actions and a "Declare incident" menu action.
- Maintenance: Maintenance section of the Incidents tab, "Open maintenance" banner action, "Schedule maintenance".
- Anomalies, Dashboards: their own tabs. Logs, metrics and traces: sections of the Signals tab.
- Dependencies: Dependencies tab with the inline editor for managers and a "Depends on" rail section; the dependency alert above the old detail page is gone.

BREAKING CHANGES:
- `incidentRoutes.routes.systemHistory` (`/systems/:systemId/incidents`) and `maintenanceRoutes.routes.systemHistory` (`/systems/:systemId/maintenance`) are removed; the hub's Incidents tab replaces both. Link to `resolveRoute(catalogRoutes.routes.systemTab, { systemId, tab: SystemTabIds.incidents })`. Old URLs redirect.
