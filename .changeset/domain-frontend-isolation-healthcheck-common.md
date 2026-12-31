---
"@checkstack/healthcheck-common": minor
---

Own the health check editor's plugin contract so peer domain plugins no longer import `@checkstack/healthcheck-frontend`: `HealthCheckEditorSectionSlot`, `AssignmentSettingsSectionSlot`, their context types, `EditorSavePart`, `RegisterEditorPart`, the `useEditorPartRegistration` hook, `healthCheckEditorSectionAnchor` (the `hc-section-<id>` deep-link anchor) and the `useStrategySchemas` hook. Adds `react` as a dependency (hooks over the plugin's own contract, like `triage-common`).
