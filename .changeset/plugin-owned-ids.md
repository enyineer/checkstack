---
"@checkstack/backend": major
"@checkstack/backend-api": major
"@checkstack/ai-backend": major
"@checkstack/voice-backend": major
"@checkstack/voice-common": minor
"@checkstack/catalog-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/storage-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/secrets-backend": patch
"@checkstack/auth-backend": patch
---

Everything an installed plugin names belongs to its own namespace. The ids built-in plugins stored before this rule (`memory`, `bullmq`, `redis`, the speech library entries) stay valid as they are, so no stored setting changes.

BREAKING CHANGES:
- Services have one owner. A plugin cannot provide a service of the platform or of another plugin, and the services and extension points of a plugin that does not ship with the platform start with its plugin id.
- Queue and cache backends, speech library entries and AI script contexts of such a plugin are `<pluginId>.<id>`.
- A plugin emits only hooks that start with its own plugin id, plus the shared `core.resource.*` events.
- A top-level HTTP segment (`registerHttpHandler({ mount })`) starts with `<pluginId>-`.
- `createOwnedRegistry`: the new id mode `"legacy"` keeps the bare ids of built-in plugins, and `"global"` requires `notNamespaced`.
