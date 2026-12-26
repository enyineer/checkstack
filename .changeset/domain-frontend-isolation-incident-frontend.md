---
"@checkstack/incident-frontend": patch
---

Own the per-system incident badge data (`SystemIncidentBadgeDataProvider`, filling `CatalogBrowseDataBoundarySlot`) instead of reading it from `@checkstack/dashboard-frontend`; drops that dependency.
