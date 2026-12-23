---
"@checkstack/backend-api": major
"@checkstack/common": major
"@checkstack/ai-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/secrets-backend": patch
"@checkstack/storage-backend": patch
"@checkstack/triage-backend": patch
"@checkstack/embed-backend": patch
"@checkstack/tips-backend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/command-backend": patch
"@checkstack/satellite-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/gitops-backend": patch
"@checkstack/voice-backend": patch
"@checkstack/oncall-backend": patch
"@checkstack/problems-backend": patch
"@checkstack/telemetry-backend": patch
---

Write a local id at every extension point

Some extension points asked for `nats`, others for `acme-nats.nats`. Now every one of them takes the local id and the platform adds your plugin id. An id that already starts with your own plugin id is taken as it is, so code that wrote the full id still works. The stored ids are the same as before.

BREAKING CHANGES:

- An id with a dot must start with your own plugin id. Any other dotted id is refused at registration, with the plugin and the id in the error.
- The `contributions.ids` setting of `createExtensionPoint` is `"local"`, `"qualified"`, `"legacy"` or `"given"`. `"either"` is removed.
