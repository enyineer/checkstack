---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/frontend-api": major
"@checkstack/signal-common": major
"@checkstack/notification-common": major
"@checkstack/notification-backend-api": major
"@checkstack/healthcheck-common": major
"@checkstack/problems-common": major
"@checkstack/tips-common": major
"@checkstack/ai-backend-api": major
"@checkstack/embed-backend-api": major
"@checkstack/dashboards-backend-api": major
"@checkstack/status-page-backend-api": major
"@checkstack/scripts": patch
---

Say which plugin you are in one way

Every helper that names something for your plugin takes one object with `plugin` and a local `id`, and builds the full id itself. You no longer type your plugin id into a string, so an id can not drift from the plugin that owns it. No id value changed, so stored data and permissions keep working without a migration.

BREAKING CHANGES:

- `defineResource`, `defineAccessRule`, `defineCapabilities` and `defineMessages` take one object: `defineResource({ plugin: pluginMetadata, id: "station", ... })`.
- `createRoutes({ plugin: pluginMetadata, routes })` takes the plugin metadata, not a repeated id string.
- `createClientDefinition({ plugin: pluginMetadata, contract })` replaces `createClientDefinition(contract, pluginMetadata)`.
- `createSignal`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `defineHook`, `defineProblemKind`, `defineTourChapter`, `defineAiToolRef`, `defineEmbedWidget` and the dashboard and status page spec helpers take `{ plugin, id, ... }`.
- `extensionScope(pluginMetadata)` is `extensionScope({ plugin: pluginMetadata })`.
- `qualifyResourceType(pluginId, resource)` is `qualifyResourceType({ pluginId, resource })`, and `qualifyTipId` takes `{ plugin, id }`.
- The curried factories are plain functions: `createAlertTypeFactory(plugin).defineAlertType(...)` is `defineAlertType({ plugin, id, ... })`, and `createDiagramExtensionFactory(plugin, id)(...)` is `defineDiagramExtension({ plugin, ... })`. `createCollapseKeyBuilder` and `createSubjectKindBuilder` take one object.
