---
"@checkstack/signal-common": major
"@checkstack/backend-api": minor
"@checkstack/backend": patch
"@checkstack/frontend": patch
---

Fix runtime frontend hot-load after a plugin install or uninstall. The backend used to forward `PLUGIN_INSTALLED` / `PLUGIN_DEREGISTERED` only for plugin ids ending in `-frontend`, but the install hook fires only for backend packages (never for a bundle's frontend sibling) and carries package names, so no browser ever loaded a runtime plugin without a reload, for a single-package plugin or a three-package bundle, and the uninstall signal carried a package name where the registry expects a plugin id.

Now the decision comes from the shared `plugins` row (`checkstack.type` `frontend` or `plugin` on a runtime-installed package), not a name suffix, so every pod agrees. `pluginInstalled` is emitted by `hydrateAndLoadPlugin` for every package that is loaded or serves a frontend remote, and both hooks carry `hasFrontendRemote`. The signals carry the package name, the browser loads by package name and remembers which plugin id each remote registered so it can unload by package name.

BREAKING CHANGES:
- The `PLUGIN_INSTALLED` and `PLUGIN_DEREGISTERED` payload is `{ packageName }` instead of `{ pluginId }`.
- The frontend loader's `unloadPlugin` takes `{ packageName }` instead of a plugin id.
