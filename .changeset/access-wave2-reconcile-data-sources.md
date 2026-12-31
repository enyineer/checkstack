---
"@checkstack/dashboards-common": major
"@checkstack/dashboards-backend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/slo-common": patch
"@checkstack/metricstream-common": patch
"@checkstack/logstream-common": patch
"@checkstack/tracestream-common": patch
---

Dashboard data source specs must declare `requiredCapabilities` (no more inference from the owning plugin's view capabilities). Every built-in data source names its capability (`healthcheck.viewStatus`, `slo.viewSlos`, `metricstream.view`, `logstream.view`, `tracestream.view`), `checkDataSourceSpec` rejects a spec without it, and the building-blocks tool no longer returns `requiredCapabilitiesInferred`.

BREAKING CHANGES:
- `DashboardDataSourceSpec.requiredCapabilities` is required. Declare the capability ids the viewer needs (or `[]`).
- `resolveDataSourceRequirement` no longer takes a `registry` and `DataSourceRequirement.inferred` is removed.
