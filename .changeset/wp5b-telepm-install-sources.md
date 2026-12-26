---
"@checkstack/common": major
"@checkstack/backend-api": major
"@checkstack/backend": major
"@checkstack/pluginmanager-common": major
"@checkstack/pluginmanager-frontend": minor
"@checkstack/outbound-proxy-common": minor
"@checkstack/outbound-proxy-backend": minor
"@checkstack/outbound-proxy-backend-api": minor
---

Open the plugin install sources and make pinned-artifact titles translatable.

BREAKING CHANGES:

- `PluginSource` is an open envelope `{ type: string, ...fields }` (was a closed discriminated union). The dead `catalog` source and `CatalogPluginSource` are removed. The built-in `npm`, `tarball` and `github` schemas stay exported for the installers.
- `PluginInstaller` now describes itself (`id`, `label: Text`, `description?`, `input: "form" | "upload"`, `fields`), and `PluginInstallerRegistry` gains `register({ installer, owner })` and `list()`. Plugins contribute install sources through the new `pluginInstallerExtensionPoint` (ids are qualified `<pluginId>.<id>`).
- New `pluginmanager.listInstallSources` procedure; the install page builds its tabs from it instead of a hard-coded list (api-snapshot regenerated with `--accept-breaking`).
- `PinnedArtifact` providers return `PinnedArtifactInput`, whose `title` is `Text`; the offline listing and export carry the resolved string.

Persisted data is unchanged: `plugins.source` rows keep the same JSON (`type` plus fields), so installed plugins and reinstall keep working; no migration.
