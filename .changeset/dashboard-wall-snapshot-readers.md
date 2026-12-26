---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/slo-common": minor
"@checkstack/slo-backend": minor
"@checkstack/slo-frontend": minor
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/catalog-frontend": minor
---

Dashboard wall snapshot readers for health status, health metrics, SLO objectives and metric streams.

- The pure frame mapping of these dashboard data sources moved from each `*-frontend` into its `*-common` package (health status and metrics, SLO objectives, metric frames) so the server-side readers and the browser draw the same thing.
- Each backend registers a `DashboardSnapshotReader` that gates the ids a query names (check configurations, objectives, streams) with the link creator's rule or team grants before it reads.
- Catalog fills `WallLinkEnvironmentPickerSlot` with an environment picker for Home wall links.
- Not breaking: the moved helpers were internal `dashboards/*.logic` modules of the frontend packages (not package exports); the `*-common` packages now export them.
