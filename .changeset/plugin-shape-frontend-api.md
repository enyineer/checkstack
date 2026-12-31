---
"@checkstack/frontend-api": major
---

Extensions are branded: `FrontendPlugin.extensions` accepts only values built by `createSlotExtension`, `defineMetadataExtension`, `defineHeadless`, `defineDashboardWidget` or an `extensionScope(pluginMetadata)` (`ext.slot`, `ext.metadata`, `ext.headless`, `ext.dashboardWidget`), which prefixes ids with the plugin id. Adds `tour` and `mentions` fields to `createFrontendPlugin`, makes `apis` optional, and adds `createSlot(id, { contextKey })` for per-row slots plus a dev-mode warning for unstable slot context values.

BREAKING CHANGES:
- A raw `{ id, slot, component }` literal in `extensions` no longer compiles. Build it with `extensionScope(pluginMetadata).slot(...)` or `createSlotExtension(...)`.
- `metadata` is required when the slot declares a metadata type, and a metadata-only extension uses `ext.metadata(...)` instead of `component: () => null`.
- `ExtensionSlot` compares context values (or the slot's `contextKey`) instead of relying on the object identity; memoize arrays and objects in slot contexts.
