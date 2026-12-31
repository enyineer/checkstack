---
"@checkstack/integration-common": major
"@checkstack/secrets-common": major
"@checkstack/telemetry-common": major
"@checkstack/auth-common": major
"@checkstack/storage-common": major
"@checkstack/ui": major
"@checkstack/integration-frontend": major
"@checkstack/secrets-frontend": major
"@checkstack/telemetry-frontend": major
"@checkstack/storage-frontend": major
---

Every test-connection RPC (integration, secrets, telemetry, auth strategy, storage probe) now returns `{ ok, message, details?, durationMs? }`.

BREAKING CHANGES:
- Integration `testConnection` / `testProviderConnection` return `ok` instead of `success`, and `message` is always present.
- The shared connection-test panel types come from `@checkstack/common`.
