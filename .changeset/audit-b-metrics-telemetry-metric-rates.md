---
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
---

Counter rates and increases are right for every check phase and sample interval.

- A metric check compares the newest sample with the one a whole window earlier, even when that one lies before the window. A 60-second window over an app that reports once a minute no longer reads 0, depending on when in the minute the check runs.
- Charts and wall screens divide a counter's increase by the real time between two samples. A counter reported every 5 minutes is no longer drawn 5 times too high.
- `getMetricBuckets` and `getMetricBucketsByLabel` return the rate as `increasePerSecond`.
- A short time range from last week shows its data in hours when its minutes are already rolled up, instead of "no data".
