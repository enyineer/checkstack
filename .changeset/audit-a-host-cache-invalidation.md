---
"@checkstack/cache-utils": patch
"@checkstack/cache-api": minor
"@checkstack/backend": patch
---

A change to roles, teams, health checks or other cached data is no longer undone by a read that was running at that moment. This now also holds for changes that clear a group of entries, and between several servers that share a Redis cache.

`CacheProvider.isShared` (optional) tells whether other instances see what this one writes.
