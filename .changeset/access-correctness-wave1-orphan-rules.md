---
"@checkstack/cache-memory-backend": patch
"@checkstack/cache-redis-backend": patch
"@checkstack/queue-bullmq-backend": patch
"@checkstack/queue-memory-backend": patch
"@checkstack/cache-memory-common": major
"@checkstack/cache-redis-common": major
"@checkstack/queue-bullmq-common": major
"@checkstack/queue-memory-common": major
---

Stop registering the vestigial access rules of the cache and queue backend plugins; no procedure or page was gated on them (the settings use `cache.cache.*` and `queue.queue.*`). Stored role grants for them are removed by the existing orphan cleanup at boot.

BREAKING CHANGES:
- `cacheMemoryAccessRules`, `cacheRedisAccessRules`, `queueBullmqAccessRules` and `queueMemoryAccessRules` are removed. There is nothing to register; use `cache.cache.*` / `queue.queue.*` to gate cache and queue settings.
