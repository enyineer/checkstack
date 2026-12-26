---
"@checkstack/dashboards-backend": major
---

Move the dashboards backend contract into `@checkstack/dashboards-backend-api` so domain plugins no longer depend on the dashboards backend.

BREAKING CHANGES:
- `dashboardBlockExtensionPoint`, `DashboardBlockExtensionPoint`, `DashboardDataSourceBlock` and `DashboardWidgetBlock` are no longer exported from `@checkstack/dashboards-backend`. Import them from `@checkstack/dashboards-backend-api`.
- `DashboardSnapshotReader`, `DashboardSnapshotReadArgs`, `DashboardSnapshotResult`, `DashboardWidgetSnapshotReader`, `DashboardWidgetSnapshotReadArgs` and `DashboardWidgetSnapshotResult` moved to `@checkstack/dashboards-backend-api`.
