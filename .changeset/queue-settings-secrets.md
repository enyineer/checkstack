---
"@checkstack/backend": patch
"@checkstack/queue-api": minor
"@checkstack/cache-api": minor
"@checkstack/queue-backend": patch
"@checkstack/cache-backend": patch
"@checkstack/test-utils-backend": patch
---

The queue and cache settings show the configuration that is in use. The form read it from the wrong place and was always empty. `QueueManager.getConfigView` and `CacheManager.getConfigView` return a backend's stored configuration without its secrets.

The selected cache backend serves as soon as its plugin has started, before the other plugins do. What they cached while starting used to be dropped.
