---
"@checkstack/common": minor
"@checkstack/backend": minor
"@checkstack/signal-backend": patch
"@checkstack/anomaly-common": minor
"@checkstack/auth-common": minor
"@checkstack/automation-common": minor
"@checkstack/catalog-common": minor
"@checkstack/healthcheck-common": minor
"@checkstack/logstream-common": minor
"@checkstack/maintenance-common": minor
"@checkstack/navigation-common": minor
"@checkstack/notification-common": minor
"@checkstack/pluginmanager-common": minor
"@checkstack/script-packages-common": minor
"@checkstack/status-page-common": minor
"@checkstack/telemetry-common": minor
"@checkstack/triage-common": minor
"@checkstack/usage-reporting-common": minor
---

A registration-time input-bounds audit replaces the 12 generated per-package `input-bounds.test.ts` files. Every string and array in a contract procedure input must be bounded: the plugin manager checks it at boot in development and test (`validateContractInputBounds`, like `enforceConfigBounds`), `bun run check:input-bounds` runs it over every `*-common` contract and is part of `bun run check`, and `auditContractInputBounds` is exported from `@checkstack/common`. The tests that pin exact limits and defaults (healthcheck, incident, maintenance, slo, anomaly and satellite list windows) stay.

The audit found about 80 unbounded inputs, now bounded (automation definitions, script test env maps, the plugin install source, notification registration and delivery schedule fields, sandbox network allow list, status page theme, telemetry bindings, link URLs, service-only auth inputs and more). `signal-backend` asks `auth.filterUsersByAccessRule` in chunks of 1000 ids to stay within the new bound.

BREAKING CHANGES:
- An input that used to pass with an oversized string or array (for example a link URL over 2000 characters, an automation condition list over 200 entries, a plugin source field over its limit) is rejected with `BAD_REQUEST`. Stored data is not affected: only the contract inputs are validated.
