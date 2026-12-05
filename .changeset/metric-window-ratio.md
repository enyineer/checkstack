---
"@checkstack/metricstream-common": minor
"@checkstack/metricstream-backend": minor
"@checkstack/metricstream-frontend": minor
"@checkstack/backend-api": minor
"@checkstack/healthcheck-backend": minor
---

Add ratio checks to the Metric Window collector. Set an optional `denominatorMetricName` (with `denominatorLabelFilters`, `numeratorField`, `denominatorField` and `minDenominator`) to divide one selection by another over the same whole-minute window, for error rates (5xx / all requests), saturation (backends / max connections) and mean latency (histogram `_sum` / `_count`). Counter increases stay reset-aware on both sides. New result fields: `ratio` (anomaly-enabled, lower is better), `ratioEvaluated`, `denominatorValue` and `denominatorSampleCount`. A ratio whose denominator has no samples, is 0, or is below `minDenominator` is skipped (`ratio` 0, `ratioEvaluated` false), so low traffic does not page.

Collectors can now implement an optional `validateConfig` hook for rules that need live data. `validateConfiguration` (and so `healthcheck.propose`) runs it after the schema parse; the Metric Window collector uses it to reject `increase` / `ratePerSecond` on a gauge with a clear fix. The check editor offers the denominator with the same searchable metric and label pickers as the numerator, and the metric-stream plugin contributes AI guidance on building ratio checks and on the "no data reads as 0" trap.

BREAKING CHANGE: `MetricWindowCollector`'s constructor takes an options object (`new MetricWindowCollector({ now, lookupMetricType })`) instead of a positional clock.
