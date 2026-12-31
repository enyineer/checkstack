---
"@checkstack/healthcheck-backend": patch
---

Run history reports correct numbers:

- Average latency counts only the runs that recorded a latency. Existing hourly summaries are corrected during the upgrade.
- Long-range charts count every run once, also where the stored raw runs end inside a chart bucket.
- Run history pages have a fixed order, so runs with the same timestamp are neither repeated nor skipped.
- "In status since" is kept for every environment.
- A check that never ran no longer shows a run time of 1970 in Backstage.
