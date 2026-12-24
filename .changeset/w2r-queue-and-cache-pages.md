---
"@checkstack/queue-frontend": major
"@checkstack/cache-frontend": minor
"@checkstack/queue-common": minor
"@checkstack/cache-common": patch
"@checkstack/queue-backend": patch
"@checkstack/common": minor
"@checkstack/ui": patch
"@checkstack/scripts": patch
"@checkstack/frontend-api": patch
"@checkstack/cache-memory-backend": patch
"@checkstack/cache-redis-backend": patch
"@checkstack/queue-memory-backend": patch
"@checkstack/queue-bullmq-backend": patch
---

Queue and cache settings say how things are, in plain words:

- One line shows the state ("Working, 12 jobs waiting") and at most one notice follows.
- Before you save, one sentence says what happens to waiting jobs or to cached data.
- The chosen queue and cache are shown by name instead of by their technical id.
- Failed jobs fit a tablet without scrolling sideways. Entries and tips are under "Advanced".
- "Queue lag" is now called "Too many waiting jobs".

`registryEntryName` in `@checkstack/common` gives the readable name of a registered option.

BREAKING CHANGES:

- `@checkstack/queue-frontend` no longer exports `QueueLagAlert`. The queue page and the chip on Home show the same information.
