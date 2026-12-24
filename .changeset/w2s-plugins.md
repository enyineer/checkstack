---
"@checkstack/pluginmanager-common": major
"@checkstack/pluginmanager-frontend": minor
"@checkstack/about-common": patch
"@checkstack/about-frontend": minor
"@checkstack/backend": minor
---

Installing, upgrading and uninstalling a plugin says beforehand what changes, in words:

- The dialog names the plugin by its display name and says what it brings, that it can read and change all data, which version it replaces and that no restart is needed. You type the display name to confirm.
- A plugin that cannot work here is refused with the reason. Before, the confirm button stayed active although the install had to fail.
- Uninstalling names every plugin that stops working too, and says what happens to the data.
- Problems are sentences. What the server reported is behind "Details".
- The Plugins page shows the plugins you installed first and folds the built-in ones. Built-in plugins show the Checkstack release, installed ones the version of their server package, the same on the About page.

BREAKING CHANGES:

- `groupPackagesByFeature` takes `titles` and `releaseVersion`, and a `PluginFeature` has `installedByYou` and an optional `version`.
- `pluginOriginLabel` is removed. Use `installedByYou`.
- `pluginmanager.list` also returns `releaseVersion`, and both previews return `titles` (display names by package name).
- `GET /api/about` returns `releaseVersion` and `plugins` (`title`, `version`, `installed`). `coreVersion` and package names are gone.
