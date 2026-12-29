---
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-frontend": patch
"@checkstack/dashboards-backend": patch
"@checkstack/metricstream-common": patch
---

Dashboard panels show the right numbers and keep your edits.

- Bars average a success rate or a latency instead of adding it up, also when every value is a whole number. Counts and sums are still added up. For plugin authors: a data source marks other series that add up with `additive`.
- Stat, gauge and bar gauge panels show the right name when two queries return the same kind of series.
- The query page keeps the query you edit when you change the time range or the environment.
