---
"@checkstack/catalog-common": minor
"@checkstack/catalog-frontend": minor
"@checkstack/anomaly-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/slo-frontend": patch
"@checkstack/tracestream-frontend": patch
---

Remove the pre-hub system page slots.

BREAKING CHANGES:
- `@checkstack/catalog-common` no longer exports `SystemDetailsSlot`, `SystemDetailsTopSlot`, `SystemEditorSlot` or `SystemMetaSlot`, and the system hub no longer renders a legacy block for them on its Overview and Settings tabs. Move a full panel to `SystemTabsSlot` (or `SystemTabSectionsSlot` inside a container tab), a summary to `SystemOverviewCardsSlot`, and an editor or read-only fact to `SystemSettingsSectionsSlot`.

The old `/dependency/system/:systemId` URL now opens the system's Dependencies tab (`/systems/:systemId/dependencies`) instead of its Overview. The core tab bodies that were still typed against the old slot context now use the hub slot contexts, and the unused `HealthCheckHistory` component is gone.
