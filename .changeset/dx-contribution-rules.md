---
"@checkstack/backend-api": major
"@checkstack/test-utils-backend": major
"@checkstack/backend": patch
"@checkstack/integration-backend": patch
"@checkstack/ai-backend-api": patch
"@checkstack/auth-backend-api": patch
"@checkstack/automation-backend-api": patch
"@checkstack/catalog-backend-api": patch
"@checkstack/command-backend-api": patch
"@checkstack/dashboards-backend-api": patch
"@checkstack/embed-backend-api": patch
"@checkstack/gitops-backend-api": patch
"@checkstack/healthcheck-backend-api": patch
"@checkstack/notification-backend-api": patch
"@checkstack/oncall-backend-api": patch
"@checkstack/outbound-proxy-backend-api": patch
"@checkstack/problems-backend-api": patch
"@checkstack/satellite-backend-api": patch
"@checkstack/secrets-backend-api": patch
"@checkstack/status-page-backend-api": patch
"@checkstack/storage-backend-api": patch
"@checkstack/telemetry-backend-api": patch
"@checkstack/tips-backend-api": patch
"@checkstack/triage-backend-api": patch
"@checkstack/usage-reporting-backend-api": patch
"@checkstack/voice-backend-api": patch
---

A plugin that passes its unit tests starts on a real instance.

Every extension point declares what its methods take (`createExtensionPoint({ contributions })`): how an id is written, and which configs must be described and bounded. `createTestPlugin` and `checkstack-scripts doctor` check contributions against it with the new `checkContribution`, and jobs and workers with the new `createJobClaims`. Before, they accepted what the host refused at boot.

BREAKING CHANGES:

- `createTestPlugin` throws where the host would: on a contribution without an id, with an id outside the plugin's namespace or used twice, on a config schema with an undescribed or unbounded field, and on a misspelled method of an extension point handle. Fix the contribution; the plugin would not have started.
- `createTestPlugin` throws on a repeated job or worker id and on an invalid cron pattern. Give each its own id and a valid pattern.
- `createTestPlugin` throws on two hook subscriptions with the same `workerGroup` and when a plugin emits a hook of another plugin. Give each subscription its own group and emit only your own hooks.
- `createTestPlugin` throws on a hook payload its schema refuses, in `emitHook` and `fireHook`. Send a payload of the declared shape.

The host uses `createJobClaims` too, so both always agree. A job with an invalid cron pattern now fails when the plugin registers it.

A scaffolded speech engine now gets the id a host accepts for its library entry (`<plugin id>.<name>`).

Pass `firstParty: true` to test a plugin that ships with the platform; built-in plugins keep a few ids from before these rules.
