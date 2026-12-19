---
"@checkstack/test-utils-backend": patch
"@checkstack/ui": patch
"@checkstack/secrets-frontend": patch
"@checkstack/anomaly-common": patch
"@checkstack/auth-frontend": patch
---

Count wording and shared test helpers: counts in the secrets backend switch notice, the anomaly headline and the sign-in method user count use `countLabel`, and the connection test duration uses the shared `formatDuration` (so 1250 ms reads "1.2 s"). `@checkstack/test-utils-backend` now exports `runProbe` (drives a strategy and collector the way the executor does) and `createVendorRedirect` (test-only fetch origin redirect) instead of per-plugin copies.
