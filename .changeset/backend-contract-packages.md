---
"@checkstack/catalog-backend-api": minor
"@checkstack/healthcheck-backend-api": minor
"@checkstack/dashboards-backend-api": minor
---

Add the backend contract packages `@checkstack/catalog-backend-api`, `@checkstack/healthcheck-backend-api` and `@checkstack/dashboards-backend-api` (`checkstack.type: "backend-api"`). A domain plugin's backend never depends on another domain plugin's backend; what domain backends share (extension points, hooks, contributor and reader interfaces, entity kind ids) lives in the owner's contract package, the backend equivalent of a `-common` package.

- `@checkstack/catalog-backend-api`: `systemHubExtensionPoint`, `systemHubChangeHook`, the system hub types (`SystemHubContributor`, `SystemSituationPart`, ...), `situationRelay`, `withSystemSituationRelay`, `catalogHooks`, `CATALOG_SYSTEM_ENTITY_KIND`, `CATALOG_GROUP_ENTITY_KIND`.
- `@checkstack/healthcheck-backend-api`: `healthCheckHooks`, `HEALTH_ENTITY_KIND`, `classifyHealthChange`, `HealthChangeClassification` and the health entity id helpers.
- `@checkstack/dashboards-backend-api`: `dashboardBlockExtensionPoint`, `DashboardBlockExtensionPoint`, `DashboardDataSourceBlock`, `DashboardWidgetBlock`, `DashboardSnapshotReader`, `DashboardWidgetSnapshotReader` and their read args and results.
