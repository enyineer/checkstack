---
"@checkstack/status-page-common": minor
"@checkstack/status-page-backend": minor
"@checkstack/status-page-frontend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-common": minor
"@checkstack/incident-backend": patch
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-backend": patch
---

Status page widget configs are declared once, with form hints, in the owning plugin's common package (`BannerConfigSchema` and friends in healthcheck-common, `IncidentsConfigSchema` in incident-common, `MaintenanceConfigSchema` in maintenance-common, the content and event-feed schemas in status-page-common).

- `listWidgetTypes` serves each widget's `configSchema`, `defaultConfig` and `previewFromConfig`.
- The builder renders every block config with the shared form and contributed editor parts (`defineWidgetEditorPart`, `withWidgetEditorParts`, `StatusWidgetEditorPartSlot`, `defineStatusWidgetEditorPart`); the event-feed scope tree is such a part. Config problems show inline on the block, and the subscriber rate limit is a schema form with an inline error.
- `updateStatusPage` rejects a layout whose block configs do not fit their widget schemas, with every issue at `draftLayout.<i>.config.<field>`, and the AI dry run validates block configs against the registered widgets (`statusWidgetConfigRegistry`).
- History windows (`days`, `pastMaxAgeDays`) are duration fields stored in days, as before.
