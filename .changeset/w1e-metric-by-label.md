---
"@checkstack/metricstream-common": major
"@checkstack/metricstream-backend": minor
"@checkstack/metricstream-frontend": minor
---

A metric split by a label no longer drops values. With more than 10 values, the 9 largest get a series and the rest is summed into "Other (N)", so a stacked chart shows the true total. The panel says "9 of 14 shown, the rest is in Other.". The new read `getMetricBucketsByLabel` computes this in one request (also available to AI agents), and both bucket reads report when a selection has more than 20,000 series. An exact metric name is now always found, even when many other names contain it.

BREAKING CHANGES:
- `planMetricSeries` and `resolveGroupValues` are removed from `@checkstack/metricstream-common`. Use `planMetricRead` and `metricReadSeries`.
