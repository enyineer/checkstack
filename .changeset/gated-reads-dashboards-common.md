---
"@checkstack/dashboards-common": major
---

A data source's `useQueryData` returns a gated read of its frames, so a panel shows "No access" for a denied read and the error badge for a failed one, never an empty chart. `defineDashboardDataSource` accepts `optionalReads`.

BREAKING CHANGES:
- `DataSourceQueryResult` is now `GatedRead<DataFrame[]>` instead of `{ frames, isLoading, error }`. Return a gated read (`mapRead` / `mergeReads` from `@checkstack/frontend-api`).
