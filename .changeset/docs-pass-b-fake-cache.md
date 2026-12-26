---
"@checkstack/test-utils-backend": minor
---

`createTestPlugin` gives a plugin that depends on `coreServices.cacheManager` a working in-memory cache instead of failing with "did not provide core.cacheManager". `createFakeCacheManager` is exported too: it honors TTLs and invalidations and shows what is cached in `entries`, so a test can prove that a write invalidates what a read cached.
