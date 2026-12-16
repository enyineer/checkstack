---
"@checkstack/dashboard-frontend": major
---

A domain frontend must not depend on another domain frontend. The shared per-system badge data provider moved to the plugins that own the data, and the catalog entry points are read from `@checkstack/catalog-common`.

BREAKING CHANGES:
- Removed `SystemBadgeDataProvider`, `useSystemBadgeData`, `useSystemBadgeDataOptional`, `systemBadgeDataReads` and `SystemBadgeData`. Health, incident and maintenance badge data are now provided by `healthcheck-frontend`, `incident-frontend` and `maintenance-frontend` themselves.
- No longer fills `CatalogBrowseDataBoundarySlot`, and no longer depends on `@checkstack/catalog-frontend`, `@checkstack/incident-common` or `@checkstack/maintenance-common`.
