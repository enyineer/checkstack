---
"@checkstack/backend": patch
---

Fix runtime-installed plugins failing to load. The plugin loader fetched the resource resolver registry as the loading plugin, which a runtime-installed plugin is not allowed to do, so every plugin installed from the Plugins page failed with "Service 'core.resourceResolverRegistry' is a host service". The platform now reads it as core.
