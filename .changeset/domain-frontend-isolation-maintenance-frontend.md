---
"@checkstack/maintenance-frontend": patch
---

Own the per-system maintenance badge data (`SystemMaintenanceBadgeDataProvider`, filling `CatalogBrowseDataBoundarySlot`) instead of reading it from `@checkstack/dashboard-frontend`; drops that dependency.
