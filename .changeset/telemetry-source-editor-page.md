---
"@checkstack/telemetry-frontend": minor
"@checkstack/telemetry-common": minor
"@checkstack/ai-backend": patch
---

Telemetry sources are now created and edited on a full-page source editor instead of the "Add source" and "Edit source" dialogs.

- New settings sub-routes `telemetryRoutes.routes.sourceCreate` (`/settings/telemetry/source/new`, gated on `createSource`) and `telemetryRoutes.routes.sourceEdit` (`/settings/telemetry/source/:sourceId`, gated on `updateSource`), shown below Settings > Telemetry in the breadcrumbs.
- The editor groups the fields into sections in the order you decide them: Source type (create only), Name, Connection (config, where it runs, Test connection), Streams, Schedule (pull types) and Ownership (create only), with one-line summaries, a section index and one sticky Save. Save jumps to the first blocker instead of failing.
- The create route takes a prefill: `?signal=&stream=` presets a stream binding and narrows the type catalog to that signal, `?type=` preselects a type, and `?returnTo=` is where the editor returns after saving or cancelling. A stream's Sources section uses it, so adding or editing a source from a stream comes back to that stream.
- Webhook secrets and push tokens are revealed once, in place, right after creating.
- Unsaved changes are guarded; the edit page seeds its draft once from `getSource`.
- `@checkstack/ai-backend`: the docs index reflects the updated telemetry sources developer guide and the ship-logs and ship-metrics guides.

The removed `AddSourceDialog`, `EditSourceDialog` and `SourceConfigFields` components were internal (never exported from the package entry).
