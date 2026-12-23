---
"@checkstack/backend-api": minor
"@checkstack/backend": patch
"@checkstack/automation-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/integration-backend": patch
"@checkstack/metricstream-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/storage-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/voice-backend": patch
---

An upgrade finishes on its own when the database stalls for a moment while the new version starts. Converting stored automations, moving secrets into the secret store, turning subscriptions into follows and similar one-time steps were given up on the first error and only tried again at the next restart. They are now repeated in the background until they succeed.

- New `runUpgradeStep` in `@checkstack/backend-api` for plugins that upgrade data in `afterPluginsReady`.
- Copying team access to telemetry sources no longer skips a source for good when it failed once.
- Encrypting secrets that an older release stored in the clear (GitOps providers, telemetry sources, connection backups, channel, storage and voice settings) is one of these steps. `healStoredConfigs` now throws at the end when a config could not be read for another reason than its content.
- Deciding which data an installed plugin continues with (after a rename, or when a built-in plugin has its id) is tried again for up to 21 seconds before the plugin's migrations run. When it keeps failing, the plugin does not start and its data is untouched.
- An installed plugin written for 0.x that fails to start is part of the notice administrators see after the upgrade, also when it declares no supported release. `registerHttpHandler(handler, path)` from 0.x is refused with the new form instead of failing every request.
- A plugin whose id a built-in plugin took over keeps its configs as well as its tables, and gets both back with a version that has an id of its own.
- Errors of the config store and the old API are recognized across two copies of `@checkstack/backend-api`, as they appear when an installed plugin brings its own.
