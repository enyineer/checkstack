---
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
---

`getMetricBuckets` additionally returns the metric's registered `unit` (nullable, optional), so charts that only know the stream and metric name can format values.
