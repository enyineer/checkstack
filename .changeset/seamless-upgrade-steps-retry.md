---
"@checkstack/backend-api": minor
"@checkstack/automation-backend": patch
"@checkstack/dashboards-backend": patch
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
