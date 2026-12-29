---
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": patch
---

Uptime and run statistics are correct over long ranges, and old results are cleaned up.

- Uptime over 30 or 90 days counts the hourly and daily summaries too. Before, it only saw the raw runs of the last 7 days.
- Statistics are counted in the database, so a long range no longer loads every run into memory.
- The 95th percentile of the latency covers every run of the window. It is left out where only daily summaries are left (after 30 days by default), because they cannot give it.
- `getBulkRunStats` takes `percentiles: false` to leave the 95th percentile out, which is faster for many systems.
- Runs without a latency no longer lower the average latency, except where only daily summaries are left.
- Runs of a satellite have their own hourly summary instead of being mixed into the local one. Summaries stored before the upgrade cannot be split.
- An interrupted cleanup no longer counts hours twice in the daily summary.
- Results of checks that are no longer assigned, and of deleted systems, are removed after the default retention times.
