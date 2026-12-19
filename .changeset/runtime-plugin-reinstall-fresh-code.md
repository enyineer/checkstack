---
"@checkstack/backend": patch
"@checkstack/backend-api": minor
"@checkstack/common": minor
"@checkstack/frontend": patch
"@checkstack/frontend-api": minor
"@checkstack/signal-common": minor
"@checkstack/usage-reporting-frontend": patch
---

Load the new code when a runtime plugin is reinstalled at another version, without a restart or a page reload.

- Every runtime install unpacks into its own store directory under `runtime_plugins/.store/`, linked from `runtime_plugins/node_modules/<package>`. The backend imports a runtime plugin through the link's real path, so a reinstalled version (and its own dependencies) is a fresh module instead of the cached old one. Unreferenced store directories are pruned.
- Frontend remotes are built and served under a versioned base, `/assets/plugins/<package>/@<version>/` (`pluginAssetBase` / `parsePluginAssetPath` in `@checkstack/common`). The unversioned path still serves remotes built before this change; a version that is no longer installed gets a 404.
- `/api/plugins`, the inlined boot list, the `pluginInstalled` hook and the `PLUGIN_INSTALLED` signal carry the installed `version`. `remoteEntryFor` and `loadSinglePlugin` take it, and the loader replaces an already registered remote (`registerRemotes(..., { force: true })`).
- Usage-report error fingerprints drop the version segment, so a release keeps the same fingerprint.
- `defineFederationRemote` builds a remote with that versioned base (from the plugin's `package.json` version). The helper it uses imports no other workspace package, so a plugin's `vite.config.ts` still loads.
- `getLazyContribution` caches a component per loader, not only per id, so a page of a reinstalled plugin renders the new version instead of the component cached for the old one.
