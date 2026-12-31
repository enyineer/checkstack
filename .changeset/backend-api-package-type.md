---
"@checkstack/common": minor
"@checkstack/backend": patch
"@checkstack/dev-server": patch
---

Add the `backend-api` value to `checkstack.type` (`pluginPackageTypeSchema`): a plugin's backend contract package, installed with the plugin it belongs to, never loaded as a backend plugin. The plugin discovery skips it, and the plugin manager installs it before the backend that depends on it.
