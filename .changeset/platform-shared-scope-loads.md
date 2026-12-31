---
"@checkstack/cache-utils": patch
"@checkstack/scripts": patch
"@checkstack/secrets-backend-api": patch
"@checkstack/ingest-utils": patch
---

A cache invalidation also stops running loads of a plugin that brings its own copy of the cache helpers. The queue plugin template reads cron patterns in UTC and takes a time zone, like the queue contract asks. Two internal constants are no longer exported.
