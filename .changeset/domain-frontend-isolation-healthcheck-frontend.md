---
"@checkstack/healthcheck-frontend": major
---

A domain frontend must not depend on another domain frontend. The editor section slots and their helpers moved to `@checkstack/healthcheck-common`, and the per-row system health badge data is now owned by this package (`SystemHealthBadgeDataProvider`, filling `CatalogBrowseDataBoundarySlot`) instead of the dashboard shell.

BREAKING CHANGES:
- Removed `HealthCheckEditorSectionSlot`, `AssignmentSettingsSectionSlot`, `HealthCheckEditorSectionContext`, `AssignmentSettingsSectionContext`, `EditorSavePart`, `RegisterEditorPart`, `useEditorPartRegistration`, `sectionAnchor` and `useStrategySchemas` from this package. Import them from `@checkstack/healthcheck-common` (`sectionAnchor("more")` is now `healthCheckEditorSectionAnchor({ section: "more" })`).
- No longer depends on `@checkstack/catalog-frontend` or `@checkstack/dashboard-frontend`.
