---
"@checkstack/common": minor
"@checkstack/backend": minor
"@checkstack/signal-backend": patch
"@checkstack/anomaly-common": major
"@checkstack/auth-common": major
"@checkstack/automation-common": major
"@checkstack/catalog-common": major
"@checkstack/healthcheck-common": major
"@checkstack/logstream-common": major
"@checkstack/maintenance-common": major
"@checkstack/navigation-common": major
"@checkstack/notification-common": major
"@checkstack/pluginmanager-common": major
"@checkstack/script-packages-common": major
"@checkstack/status-page-common": major
"@checkstack/telemetry-common": major
"@checkstack/triage-common": major
"@checkstack/usage-reporting-common": major
---

A registration-time input-bounds audit replaces the 12 generated per-package `input-bounds.test.ts` files. Every string and array in a contract procedure input must be bounded: the plugin manager checks it at boot in development and test (`validateContractInputBounds`, like `enforceConfigBounds`), `bun run check:input-bounds` runs it over every `*-common` contract and is part of `bun run check`, and `auditContractInputBounds` is exported from `@checkstack/common`. The tests that pin exact limits and defaults (healthcheck, incident, maintenance, slo, anomaly and satellite list windows) stay.

The audit found about 80 unbounded inputs, now bounded (automation definitions, script test env maps, the plugin install source, notification registration and delivery schedule fields, sandbox network allow list, status page theme, telemetry bindings, link URLs, service-only auth inputs and more). `signal-backend` asks `auth.filterUsersByAccessRule` in chunks of 1000 ids to stay within the new bound.

BREAKING CHANGES:
- An input that used to pass with an oversized string or array (for example a link URL over 2000 characters, an automation condition list over 200 entries, a plugin source field over its limit) is rejected with `BAD_REQUEST`. Stored data is not affected: only the contract inputs are validated.
