---
"@checkstack/backend-api": minor
"@checkstack/backend": minor
"@checkstack/test-utils-backend": minor
"@checkstack/healthcheck-backend": patch
---

Add the `coreServices.rateLimiter` core service: a fixed-window limit shared by every pod (`take({ key, max, windowMs })`), backed by the same atomic Postgres upsert as the verification-code limits, namespaced per plugin and failing closed. `createFakeRateLimiter` in `@checkstack/test-utils-backend` stands in for it in unit tests.

The health check "Test now" limit (10 per user per minute) now uses it, so concurrent requests on several pods can no longer exceed the limit (the cache-based counter was a non-atomic read-then-write).
