---
"@checkstack/backend-api": major
"@checkstack/backend": patch
"@checkstack/auth-backend": patch
"@checkstack/command-backend": patch
---

Fix runtime uninstall tearing down and deleting by the npm package name instead of the plugin id the package registered under. A runtime plugin registers its routers, cleanup handlers, hook subscriptions, jobs, collectors, access rules, extension points, settings, `plugin_<id>` schema and `plugin_configs` rows under `metadata.pluginId` (`widget`), but uninstall looked everything up by the package name (`@acme/widget-backend`), so cleanup handlers never ran, routers, HTTP handlers, jobs and in-memory access rules stayed mounted, the plugin's schema was never dropped even when the user chose to delete its data, and its access rules and role mappings were never removed from the database.

Uninstall now resolves the plugin id from the new `plugins.metadata_plugin_id` column (written by every instance when it loads the backend part, filled on the first boot after the upgrade) and tears down and deletes by it, for a single-package plugin, a three-package bundle (only the backend package has a plugin id) and a backend-only package. Hook subscriptions made through `onHook` and `env.onUserDeleted`, started jobs and workers, health-check strategies and offered extension points are now removed on uninstall too. The `plugins` row, artifacts and the browser signal keep using the package name.

BREAKING CHANGES:
- `coreHooks.pluginDeregistrationRequested` payload `pluginId` is renamed `packageName` (the npm package name).
- `coreHooks.pluginDeregistering` payload `pluginId` is replaced by `packageName` and an optional `metadataPluginId`; read `metadataPluginId` for anything keyed by plugin id.
- `coreHooks.pluginDeregistered` payload `pluginId` is replaced by `packageName` and an optional `metadataPluginId`; orphan cleanup keyed by plugin id (access rules, schema, settings) must use `metadataPluginId` and skip the hook when it is absent (a `common` or `frontend` package registers nothing).
- `coreHooks.pluginInstallationRequested`, `pluginInstalling` and `pluginInstalled` payload `pluginId` is renamed `packageName`. `pluginInitialized` keeps `pluginId` and now always carries the plugin id.
