---
"@checkstack/dashboards-common": major
"@checkstack/dashboards-backend": patch
"@checkstack/dashboards-frontend": patch
---

Dashboard building blocks are checked against their schemas.

- `ai.exampleQuery` of a data source spec is typed as the spec's query type (`DataSourceAiGuide<Q>`).
- Visualization specs declare `defaultOptions`, typed as the input of `optionsSchema` (`defineVisualizationSpec`); the built-in defaults live in the shared spec and the frontend reads them from there.
- The backend registers data source blocks through `eraseDataSourceBlock`: the wall-screen snapshot reader gets the stored query parsed with the data source's `querySchema` (defaults applied) instead of an unchecked cast.

BREAKING CHANGES:
- `defineDashboardVisualization` requires `optionsSchema`, and `defaultOptions` must match its input type.
- `DashboardVisualizationSpec` requires `defaultOptions`.
