---
"@checkstack/cache-redis-common": major
"@checkstack/cache-redis-backend": patch
"@checkstack/cache-memory-common": major
"@checkstack/cache-memory-backend": patch
"@checkstack/queue-memory-common": major
"@checkstack/queue-memory-backend": patch
"@checkstack/queue-bullmq-common": major
"@checkstack/queue-bullmq-backend": patch
"@checkstack/healthcheck-container-common": patch
"@checkstack/healthcheck-container-backend": patch
"@checkstack/healthcheck-rcon-common": patch
"@checkstack/healthcheck-rcon-backend": patch
"@checkstack/healthcheck-ssh-common": patch
"@checkstack/healthcheck-ssh-backend": patch
---

These plugins can be published again: `1.0.0-rc.3` refused them because `plugin-pack` found plugin metadata problems. The container, RCON and SSH health-check plugins now give their metadata a display name ("Container health check", "RCON health check", "SSH health check"). The Redis cache, in-memory cache, in-memory queue and BullMQ queue plugins define their metadata, with a display name, once in their common package, and the backend reuses it.

BREAKING CHANGES:
- The unused `cacheRedisPluginId`, `cacheMemoryPluginId`, `queueMemoryPluginId` and `queueBullmqPluginId` exports are removed. Use `pluginMetadata.pluginId` from the same package.
