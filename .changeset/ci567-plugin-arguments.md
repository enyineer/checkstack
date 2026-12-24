---
"@checkstack/common": minor
"@checkstack/backend-api": patch
"@checkstack/frontend-api": patch
"@checkstack/automation-common": patch
"@checkstack/healthcheck-common": patch
"@checkstack/notification-common": patch
"@checkstack/problems-common": patch
"@checkstack/signal-common": patch
"@checkstack/tips-common": patch
"@checkstack/triage-common": patch
---

A plugin that calls a helper such as `defineHook`, `defineAccessRule` or `createExtensionPoint` without its `plugin` now gets an error that names the function and the missing argument (CSP317), instead of "undefined is not an object". A helper package of your own can report it the same way with `declaringPluginId`.

`resolveApiVersion` is no longer part of the plugin API: only the host calls it, so it moved to `@checkstack/common/host`. A plugin states its version as `apiVersion` in its metadata.
